/**
 * @jest-environment node
 */
import { webcrypto, pbkdf2Sync, createCipheriv, randomBytes } from 'crypto';
import { decrypt, decryptAndUpgrade, encrypt } from '../src/shared/utils/crypto';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

jest.mock('../src/shared/utils/log-helpers', () => ({ logError: jest.fn() }));

/** What earlier versions of the wallet wrote: the same format with 10,000 iterations. */
function legacy(text: string, password: string, iterations = 10000) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
    return {
        cipherText: data.toString('base64'),
        metadata: {
            keyLen: 256,
            iterations,
            salt: salt.toString('base64'),
            initializationVector: iv.toString('base64'),
            encryptionMethod: 'AES-256',
            keyDerivationMethod: 'PBKDF2WithHmacSHA256',
            hashAlgorithm: 'SHA-256',
        },
    } as Parameters<typeof decrypt>[0];
}

test('new data uses at least 600,000 iterations and can be read again', async () => {
    const data = await encrypt('a secret', 'passcode');
    expect(data.metadata.iterations).toBeGreaterThanOrEqual(600000);
    expect(await decrypt(data, 'passcode')).toBe('a secret');
    await expect(decrypt(data, 'other')).rejects.toThrow();
});

test('a backup with 10,000 iterations can still be read', async () => {
    expect(await decrypt(legacy('old backup', 'passcode'), 'passcode')).toBe('old backup');
});

test.each([0, -1, 1.5, NaN, 10000001])('a backup cannot ask for %p iterations', async (iterations) => {
    const data = legacy('x', 'passcode');
    data.metadata.iterations = iterations;
    await expect(decrypt(data, 'passcode')).rejects.toThrow('Unsupported number of iterations');
});

test('unlocking upgrades an old seed phrase once, and keeps it readable', async () => {
    const save = jest.fn().mockResolvedValue(undefined);
    expect(await decryptAndUpgrade(legacy('seed phrase', 'passcode'), 'passcode', save)).toBe('seed phrase');
    expect(save).toHaveBeenCalledTimes(1);

    const upgraded = save.mock.calls[0][0];
    expect(upgraded.metadata.iterations).toBe(600000);
    expect(await decryptAndUpgrade(upgraded, 'passcode', save)).toBe('seed phrase');
    expect(save).toHaveBeenCalledTimes(1);
});

test('a wrong passcode changes nothing', async () => {
    const save = jest.fn();
    await expect(decryptAndUpgrade(legacy('seed phrase', 'passcode'), 'other', save)).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
});

test('the wallet still unlocks if the upgrade cannot be saved', async () => {
    const save = jest.fn().mockRejectedValue(new Error('disk full'));
    expect(await decryptAndUpgrade(legacy('seed phrase', 'passcode'), 'passcode', save)).toBe('seed phrase');
});
