import { unstable_createStore as createStore } from 'jotai';
import type { AccountInfo } from '@concordium/web-sdk';
import { TokenMetadata, TokenStorage } from '@shared/storage/types';
import { getPltToken } from '@popup/shared/utils/wallet-proxy';
import { autoAddPltToAccount } from '@popup/store/token';
import { readToken, saveTokens } from '@popup/store/tokenStorage';

jest.mock('@popup/state', () => ({}));
jest.mock('wallet-common-helpers', () => ({
    mapRecordValues: (record: Record<string, unknown>, map: (value: unknown) => unknown) =>
        Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)])),
}));
jest.mock('@concordium/web-sdk', () => ({}));
jest.mock('@shared/utils/contract-helpers', () => ({}));
jest.mock('@popup/shared/AccountInfoListenerContext/AccountInfoListenerContext', () => ({}));
jest.mock('@popup/store/account', () => ({}));
jest.mock('@popup/store/settings', () => ({
    networkConfigurationAtom: jest.requireActual('jotai').atom({ genesisHash: 'main' }),
}));
jest.mock('@popup/store/utils', () => ({
    atomWithChromeStorage: () => jest.requireActual('jotai').atom({ loading: false, value: {} }),
}));
jest.mock('@popup/shared/utils/wallet-proxy', () => ({ getPltToken: jest.fn() }));
jest.mock('@shared/utils/token-helpers', () => ({
    mapPltToLoadedToken: async (id: string) => ({ id, metadataLink: id, metadata: { symbol: id } }),
}));

const token = (id: string) => ({ id, metadataLink: id });
const addition = (id: string) => ({ ...token(id), metadata: { symbol: id, addedAt: 2 } });
type Data = {
    selectedAccount: string;
    networkConfiguration: { genesisHash: string };
    tokens: Record<string, Record<string, Record<string, TokenStorage[]>>>;
    tokenMetadata: Record<string, TokenMetadata>;
};
let data: Data;
const getStorage = chrome.storage.local.get as unknown as jest.Mock;
const setStorage = chrome.storage.local.set as unknown as jest.Mock;
const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
beforeEach(() => {
    jest.clearAllMocks();
    data = {
        selectedAccount: 'A',
        networkConfiguration: { genesisHash: 'main' },
        tokens: {
            main: { A: { PLT: [token('X')] }, B: { PLT: [token('X'), token('Y')] } },
            test: { A: { PLT: [token('X')] } },
        },
        tokenMetadata: { X: { symbol: 'X', addedAt: 1 }, Y: { symbol: 'Y' } },
    };
    getStorage.mockImplementation(async () => JSON.parse(JSON.stringify(data)));
    setStorage.mockImplementation(async (update) => {
        Object.assign(data, update);
    });
    Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: { request: (_name: string, commit: () => Promise<void>) => commit() },
    });
});
afterEach(() => {
    if (original) Object.defineProperty(navigator, 'locks', original);
    else Reflect.deleteProperty(navigator, 'locks');
});

const metadata = (address: string, network = 'main') =>
    readToken(data.tokens[network][address].PLT[0], data.tokenMetadata).metadata;
const ids = (address: string) => data.tokens.main[address].PLT.map((t) => t.id);
const discover = () => saveTokens('main', 'A', 'PLT', { type: 'discover', tokens: [addition('Z')] });

it('hides a shared PLT only on the requested account and network', async () => {
    await saveTokens('main', 'A', 'PLT', { type: 'remove', tokenId: 'X' });
    expect(metadata('A')).toMatchObject({ isHidden: true, addedAt: 1 });
    expect(metadata('B').isHidden).toBeFalsy();
    expect(metadata('A', 'test').isHidden).toBeFalsy();
    expect(data.tokenMetadata.X.isHidden).toBeUndefined();
});

it('preserves legacy hidden flags and dates when another account re-adds the token', async () => {
    data.tokenMetadata.X.isHidden = true;
    await saveTokens('main', 'A', 'PLT', { type: 'replace', tokens: [addition('X')] });
    expect(metadata('A').isHidden).toBeFalsy();
    expect(metadata('A').addedAt).toBe(2);
    expect(metadata('B')).toMatchObject({ isHidden: true, addedAt: 1 });
    expect(metadata('A', 'test')).toMatchObject({ isHidden: true, addedAt: 1 });
});

it('merges new discoveries into the latest list without undoing a hide or duplicating tokens', async () => {
    await saveTokens('main', 'A', 'PLT', { type: 'remove', tokenId: 'X' });
    await discover();
    await discover();
    expect(ids('A')).toEqual(['X', 'Z']);
    expect(metadata('A').isHidden).toBe(true);
    expect(ids('B')).toEqual(['X', 'Y']);
    expect(setStorage).toHaveBeenCalledTimes(2);
});

it('retains discoveries made while the PLT editor was open', async () => {
    await discover();
    await saveTokens('main', 'A', 'PLT', { type: 'replace', tokens: [addition('X')] });
    expect(ids('A')).toEqual(['X', 'Z']);
});

it('still removes a CIS-2 token from its collection', async () => {
    data.tokens.main.A['42'] = [token('X'), token('Y')];
    await saveTokens('main', 'A', '42', { type: 'remove', tokenId: 'X' });
    expect(data.tokens.main.A['42']).toEqual([token('Y')]);
    expect(ids('A')).toEqual(['X']);
});

it.each(['account', 'network', 'unmount', 'none'])(
    'handles a delayed PLT lookup with context change = %s',
    async (change) => {
        const finish = jest.fn<void, []>();
        (getPltToken as jest.Mock).mockReturnValueOnce(
            new Promise((resolve) => {
                finish.mockImplementation(() => resolve('Z'));
            })
        );
        const info = { accountAddress: { address: 'A' }, accountTokens: [{ id: 'Z' }] } as unknown as AccountInfo;
        const controller = new AbortController();
        const pending = createStore().set(autoAddPltToAccount(info), controller.signal);
        expect(getPltToken).toHaveBeenCalledWith('Z');
        if (change === 'account') data.selectedAccount = 'B';
        if (change === 'network') data.networkConfiguration.genesisHash = 'test';
        if (change === 'unmount') controller.abort();
        finish();
        await pending;
        expect(ids('B')).toEqual(['X', 'Y']);
        expect(ids('A')).toEqual(change === 'none' ? ['X', 'Z'] : ['X']);
        expect(data.tokens.test.A.PLT).toEqual([token('X')]);
        expect(setStorage).toHaveBeenCalledTimes(change === 'none' ? 1 : 0);
    }
);
