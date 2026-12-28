import { removeFromList, web3IdCredentialLock } from '@shared/storage/update';
import type { StorageAccessor } from '@shared/storage/access';

const original = Object.getOwnPropertyDescriptor(navigator, 'locks');
const request = jest.fn((_name: string, run: () => Promise<void>) => run());

beforeEach(() => {
    request.mockClear();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
});

afterEach(() => {
    if (original) Object.defineProperty(navigator, 'locks', original);
    else Reflect.deleteProperty(navigator, 'locks');
});

function session(ids?: string[]) {
    const entries = ids?.map((id) => ({ credentialSubject: { id } }));
    const storage: StorageAccessor<{ credentialSubject: { id: string } }[]> = {
        area: 'session',
        get: async () => entries,
        set: jest.fn(),
        remove: jest.fn(),
    };
    const remove = () =>
        removeFromList(web3IdCredentialLock, (credential) => credential.credentialSubject.id === 'B', storage);
    return { entries, storage, remove };
}

it.each([
    { before: ['B'], after: [] },
    { before: ['A', 'B', 'C'], after: ['A', 'C'] },
    { before: ['B', 'B', 'C'], after: ['B', 'C'] },
    { before: ['A', 'B'], after: ['A'] },
])('removes only the completed credential from $before', async ({ before, after }) => {
    const { entries, storage, remove } = session(before);
    await remove();
    expect(request).toHaveBeenCalledWith(web3IdCredentialLock, expect.any(Function));
    expect(storage.set).toHaveBeenCalledWith(after.map((id) => ({ credentialSubject: { id } })));
    expect(entries?.map((entry) => entry.credentialSubject.id)).toEqual(before);
});

it('leaves missing or unrelated sessions untouched', async () => {
    for (const ids of [undefined, [], ['A', 'C']]) {
        const { storage, remove } = session(ids);
        await remove();
        expect(storage.set).not.toHaveBeenCalled();
    }
});

it('propagates a failed session write', async () => {
    const { storage, remove } = session(['B']);
    storage.set = async () => {
        throw new Error('storage unavailable');
    };
    await expect(remove()).rejects.toThrow('storage unavailable');
});
