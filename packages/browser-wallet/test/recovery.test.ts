import { startRecovery } from '../src/background/recovery';
import { BackgroundResponseStatus, RecoveryBackgroundResponse } from '../src/shared/utils/types';
import type { RecoveryStatus } from '../src/shared/storage/types';

const mockFetch = jest.fn();
const mockSave = jest.fn();
const mockAddIdentity = jest.fn();
const mockAddCredential = jest.fn();
const mockRespond = jest.fn();
const mockGetAccount = jest.fn();
const mockRequest = jest.fn();
let mockStatus: Partial<RecoveryStatus>;
let mockAbort: () => void;

jest.mock('@shared/storage/access', () => ({
    sessionIsRecovering: { get: () => true, set: jest.fn() },
    sessionRecoveryStatus: {
        get: () => mockStatus,
        set: (s: RecoveryStatus) => mockSave(JSON.parse(JSON.stringify(s))),
    },
    storedCurrentNetwork: { get: () => ({ genesisHash: 'test' }) },
    storedIdentities: { get: () => [] },
    storedCredentials: { get: () => [] },
    storedEncryptedSeedPhrase: { get: () => 'fixture' },
}));
jest.mock('@messaging', () => ({ InternalMessageType: { AbortRecovery: 'abort', RecoveryFinished: 'finished' } }));
jest.mock('../src/background/window-management', () => ({ openWindow: jest.fn() }));
jest.mock('../src/background/message-handler', () => ({
    __esModule: true,
    default: { sendInternalMessage: (_type: string, result: RecoveryBackgroundResponse) => mockRespond(result) },
    onMessage: () =>
        new Promise<void>((resolve) => {
            mockAbort = resolve;
        }),
}));
jest.mock('../src/background/update', () => ({
    addIdentity: (...args: unknown[]) => mockAddIdentity(...args),
    addCredential: (...args: unknown[]) => mockAddCredential(...args),
}));
jest.mock('@background/memory-store', () => ({
    MemoryStoreKeys: {},
    memoryStoreAccess: () => ({ get: () => 'fixture' }),
}));
jest.mock('@scure/bip39', () => ({ mnemonicToSeedSync: () => [0] }));
jest.mock('@shared/utils/crypto', () => ({ decrypt: jest.fn() }));
jest.mock('wallet-common-helpers', () => ({ partition: (items: unknown[]) => [[], items] }));
jest.mock('@concordium/web-sdk', () => ({
    createIdentityRecoveryRequest: () => mockRequest(),
    ConcordiumHdWallet: { fromHex: () => ({ getCredentialId: () => '00' }) },
    CredentialRegistrationId: { fromHexString: (id: string) => id },
    ConcordiumGRPCWebClient: class {
        getAccountInfo = mockGetAccount;
    },
}));

const found = {
    status: 200,
    ok: true,
    json: async () => ({
        v: 0,
        value: { preIdentityObject: { idCredPub: 'test' }, attributeList: { maxAccounts: 5 }, signature: 'test' },
    }),
};
const missing = { status: 404, ok: false };
const offline = new TypeError('Failed to fetch');
const originalFetch = global.fetch;
const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
let running: Promise<void>;

beforeEach(() => {
    jest.resetAllMocks();
    mockFetch.mockResolvedValue(missing);
    mockRequest.mockReturnValue('private-request');
    mockGetAccount.mockRejectedValue({ code: 'NOT_FOUND' });
    mockStatus = {};
    global.fetch = mockFetch;
    Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: {
            request: (_name: string, _options: unknown, run: (lock: object) => Promise<void>) => {
                running = run({});
                return running;
            },
        },
    });
});

afterEach(() => {
    global.fetch = originalFetch;
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks);
    else Reflect.deleteProperty(navigator, 'locks');
    jest.useRealTimers();
});

async function scan(...indices: number[]) {
    const providers = indices.map((ipIdentity) => ({
        ipInfo: { ipIdentity },
        metadata: { recoveryStart: `https://provider-${ipIdentity}.invalid/recover` },
    }));
    mockStatus.payload = { providers, net: 'Testnet', globalContext: {} } as RecoveryStatus['payload'];
    await startRecovery();
    await running;
}

it('keeps a recovered account across a dropped connection and checks the next provider', async () => {
    mockGetAccount.mockResolvedValueOnce({
        accountAddress: { address: 'account' },
        accountAmount: { toJSON: () => '7' },
    });
    mockFetch.mockResolvedValueOnce(found).mockRejectedValueOnce(offline);
    await scan(4, 9);
    expect(mockFetch).toHaveBeenCalledTimes(22);
    expect(mockFetch.mock.calls[2][0]).toMatch(/^https:\/\/provider-9\.invalid\//);
    expect(mockRespond).toHaveBeenCalledWith({
        status: BackgroundResponseStatus.Success,
        completedProviders: [4, 9],
        failedProviders: [{ providerIndex: 4, errorCode: 'network' }],
        added: { accounts: [{ address: 'account', balance: '7' }], identities: [{ index: 0, providerIndex: 4 }] },
    });
    expect(mockAddIdentity).toHaveBeenCalledTimes(1);
    expect(mockAddCredential).toHaveBeenCalledTimes(1);
});

it('skips an unreachable provider, preserves the failure in checkpoints and restores from a later provider', async () => {
    mockFetch.mockRejectedValueOnce(offline).mockResolvedValueOnce(found);
    await scan(0, 1);
    const failure = [{ providerIndex: 0, errorCode: 'network' }];
    expect(mockSave.mock.calls.every(([s]) => s.failedProviders?.[0]?.errorCode === 'network')).toBe(true);
    expect(mockRespond).toHaveBeenCalledWith(
        expect.objectContaining({
            status: BackgroundResponseStatus.Success,
            failedProviders: failure,
            added: { identities: [{ index: 0, providerIndex: 1 }], accounts: [] },
        })
    );
});

it('does not report an empty wallet or expose request details on an incomplete first restore', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('https://provider.invalid/recover?state=private-request'));
    await scan(0, 1);
    expect(mockRespond).toHaveBeenCalledWith(expect.objectContaining({ status: BackgroundResponseStatus.Error }));
    expect(JSON.stringify(mockRespond.mock.calls)).not.toMatch(/private-request|provider\.invalid/);
    expect(mockAddIdentity).not.toHaveBeenCalled();
});

it.each([403, 429, 500, 503])('stops a failing provider on HTTP %i after one request', async (status) => {
    mockFetch.mockResolvedValue({ status, ok: false });
    await scan(7);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockRespond).toHaveBeenCalledWith(
        expect.objectContaining({
            status: BackgroundResponseStatus.Error,
            failedProviders: [{ providerIndex: 7, errorCode: status }],
        })
    );
});

it('still completes a full gap of 404s without a warning', async () => {
    await scan(5);
    expect(mockFetch).toHaveBeenCalledTimes(20);
    expect(mockRespond).toHaveBeenCalledWith({
        status: BackgroundResponseStatus.Success,
        added: { identities: [], accounts: [] },
    });
});

it('keeps malformed provider responses out of storage and checks other providers', async () => {
    mockFetch
        .mockResolvedValueOnce({ status: 200, json: async () => JSON.parse('<html>') })
        .mockResolvedValueOnce({ status: 200, json: async () => ({ error: 'bad' }) })
        .mockResolvedValueOnce(found);
    await scan(2, 3, 4);
    expect(mockAddIdentity).toHaveBeenCalledWith([expect.objectContaining({ providerIndex: 4 })], 'test');
    expect(mockRespond.mock.calls[0][0].failedProviders).toEqual([
        { providerIndex: 2, errorCode: 'invalidResponse' },
        { providerIndex: 3, errorCode: 'invalidResponse' },
    ]);
});

it('times out an unresponsive request and clears the timer', async () => {
    jest.useFakeTimers();
    mockFetch.mockImplementationOnce(
        (_url, { signal }) =>
            new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => reject(new Error('timed out')));
                jest.advanceTimersByTime(15000);
            })
    );
    const pending = scan(1, 2);
    await pending;
    expect(mockRespond.mock.calls[0][0].failedProviders).toEqual([{ providerIndex: 1, errorCode: 'timeout' }]);
    expect(mockFetch).toHaveBeenCalledTimes(21);
    expect(jest.getTimerCount()).toBe(0);
});

it('cancels a pending fetch without sending a late failure or contacting other providers', async () => {
    mockFetch.mockImplementationOnce(
        (_url, { signal }) =>
            new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => reject(new Error('cancelled')));
                mockAbort();
            })
    );
    await scan(1, 2);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockRespond).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
});

it('does not turn local request generation failures into provider warnings', async () => {
    mockRequest.mockImplementationOnce(() => {
        throw new Error('local failure');
    });
    await scan(0, 1);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockRespond).toHaveBeenCalledWith({
        status: BackgroundResponseStatus.Error,
        reason: 'Error: local failure',
    });
});

it('resumes an interrupted account scan without repeating a failed provider or duplicating the staged identity', async () => {
    mockFetch.mockRejectedValueOnce(offline).mockResolvedValueOnce(found);
    await scan(0, 1);
    const checkpoint = mockSave.mock.calls.find(([s]) => s.credentialNumber === 2)?.[0];
    expect(checkpoint).toBeDefined();
    mockStatus = checkpoint;
    mockFetch.mockClear();
    mockRespond.mockClear();
    mockAddIdentity.mockClear();
    mockFetch.mockResolvedValueOnce(found);
    await scan(0, 1);
    expect(mockFetch.mock.calls[0][0]).toMatch(/^https:\/\/provider-1\.invalid\//);
    expect(mockRespond.mock.calls[0][0].failedProviders).toEqual([{ providerIndex: 0, errorCode: 'network' }]);
    expect(mockAddIdentity).toHaveBeenCalledWith(
        [
            expect.objectContaining({ providerIndex: 1, index: 0, name: 'Identity 1' }),
            expect.objectContaining({ providerIndex: 1, index: 1, name: 'Identity 2' }),
        ],
        'test'
    );
});

it('requires retry when there are no eligible providers', async () => {
    await scan();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockRespond).toHaveBeenCalledWith(expect.objectContaining({ status: BackgroundResponseStatus.Error }));
});

it('continues when a response body stream fails after HTTP 200', async () => {
    mockFetch
        .mockResolvedValueOnce({ status: 200, json: async () => Promise.reject(offline) })
        .mockResolvedValueOnce(found);
    await scan(1, 2);
    expect(mockRespond.mock.calls[0][0].failedProviders).toEqual([{ providerIndex: 1, errorCode: 'network' }]);
    expect(mockAddIdentity).toHaveBeenCalledWith([expect.objectContaining({ providerIndex: 2 })], 'test');
});
