import { mergeBackups, parseBackup } from '@popup/popupX/pages/Web3Id/importBackup';

const make = (id: string) => ({
    type: 'concordium-browser-wallet-verifiable-credentials',
    v: 0,
    environment: 'mainnet',
    value: {
        verifiableCredentials: [
            {
                id: `did:ccd:mainnet:sci:42:0/credentialEntry/${id}`,
                issuer: 'did:ccd:mainnet:sci:42:0/issuer',
                type: ['VerifiableCredential'],
                index: 1,
                credentialSubject: { id: `did:ccd:mainnet:pkc:${id}`, attributes: { count: 3 } },
                credentialSchema: { id },
                metadataUrl: id,
                signature: 'test',
                randomness: {},
            },
        ],
        schemas: { [id]: { properties: { credentialSubject: { properties: { attributes: { properties: {} } } } } } },
        metadata: { [id]: { title: id } },
    },
});
const read = (id: string) => parseBackup(JSON.stringify(make(id)), 'mainnet');
const empty = { verifiableCredentials: [], schemas: {}, metadata: {} };
it('merges overlapping backups once and keeps existing records', async () => {
    const save = jest.fn();
    const existing = read('aa');
    existing.metadata.aa.title = 'Existing';
    const added = await mergeBackups(existing, [read('bb'), read('aa'), read('cc'), read('bb')], save);
    expect(added.map((c) => c.metadataUrl)).toEqual(['bb', 'cc']);
    expect(save).toHaveBeenCalledTimes(1);
    const merged = save.mock.calls[0][0];
    expect(merged.verifiableCredentials).toHaveLength(3);
    expect(merged.metadata.aa.title).toBe('Existing');
    expect(Object.keys(merged.schemas).sort()).toEqual(['aa', 'bb', 'cc']);
    expect(existing.verifiableCredentials).toHaveLength(1);
});
it('keeps integer attributes exact and credential indices usable', () => {
    const [vc] = read('01').verifiableCredentials;
    expect(vc.credentialSubject.attributes.count).toBe(3n);
    expect(vc.index).toBe(1);
});
it.each([{ v: 1 }, { type: 'other' }, { environment: 'testnet' }, { value: {} }])(
    'rejects invalid envelopes %j',
    (change) => {
        expect(() => parseBackup(JSON.stringify({ ...make('01'), ...change }), 'mainnet')).toThrow();
    }
);
it('does not write malformed or incomplete batches', async () => {
    expect(() => read('bad id')).toThrow();
    const save = jest.fn();
    await expect(mergeBackups(empty, [read('aa'), { ...read('bb'), metadata: {} }], save)).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
});
it('propagates a failed storage write instead of returning a successful count', async () => {
    await expect(mergeBackups(empty, [read('aa')], () => Promise.reject(new Error('quota')))).rejects.toThrow('quota');
});
it('waits for durable storage before reporting success', async () => {
    let finish!: () => void;
    const saved = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const success = jest.fn();
    const pending = mergeBackups(empty, [read('01')], () => saved).then(success);
    await Promise.resolve();
    expect(success).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(success).toHaveBeenCalledWith(read('01').verifiableCredentials);
});
