import { MessageType, WalletMessage } from '@messaging';
import { createPresentationAccess } from '@background/presentation-access';
import { getGenesisHash } from '@shared/storage/access';

jest.mock('@shared/storage/access', () => ({ getGenesisHash: jest.fn() }));
const sender = { url: 'https://example.org/proof' };
const success = { success: true, result: { alternativeIndex: 1, proof: 'proof' } };
const allowed = { run: true } as const;
const denied = { run: false, response: { success: false, message: 'Not connected' } } as const;
const request = () => new WalletMessage(MessageType.Web3IdProof, { accountAddress: 'payer', anyOf: '[...]' });
const site = jest.fn();
const account = jest.fn();
const access = createPresentationAccess(site, account);

beforeEach(() => {
    jest.resetAllMocks();
    (getGenesisHash as jest.Mock).mockResolvedValue('mainnet');
    site.mockResolvedValue(allowed);
    account.mockResolvedValue(allowed);
});
it('uses only the original site check for an unbound presentation', async () => {
    const message = new WalletMessage(MessageType.Web3IdProof, { anyOf: '[...]' });
    await expect(access.check(message, sender)).resolves.toEqual(allowed);
    await expect(access.respond(success, message, sender)).resolves.toBe(success);
    expect(site).toHaveBeenCalledWith(message, sender);
    expect(account).not.toHaveBeenCalled();
    expect(getGenesisHash).not.toHaveBeenCalled();
});
it('does not open the prompt for a connected origin without permission for this account', async () => {
    account.mockResolvedValue(denied);
    await expect(access.check(request(), sender)).resolves.toMatchObject({ run: false });
    expect(site).not.toHaveBeenCalled();
});
it('checks the same account and sender before opening and returning the proof', async () => {
    const message = request();
    await expect(access.check(message, sender)).resolves.toEqual(allowed);
    await expect(access.respond(success, message, sender)).resolves.toBe(success);
    expect(account.mock.calls).toEqual([
        [message, sender],
        [message, sender],
    ]);
    expect(site).not.toHaveBeenCalled();
});
it('withholds a proof when approval is revoked or the wallet locks during review', async () => {
    const message = request();
    await access.check(message, sender);
    account.mockResolvedValue(denied);
    await expect(access.respond(success, message, sender)).resolves.toEqual({
        success: false,
        message: expect.any(String),
    });
});
it('does not return a proof after switching to another network with the same grant', async () => {
    const message = request();
    await access.check(message, sender);
    (getGenesisHash as jest.Mock).mockResolvedValue('testnet');
    await expect(access.respond(success, message, sender)).resolves.toMatchObject({ success: false });
});
it('fails closed on a storage error and never retries a rejection', async () => {
    const message = request();
    account.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(access.check(message, sender)).resolves.toMatchObject({ run: false });
    await access.check(message, sender);
    await expect(access.respond(denied.response, message, sender)).resolves.toBe(denied.response);
    expect(account).toHaveBeenCalledTimes(2);
});
