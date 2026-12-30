import {
    AccountAddress,
    ContractAddress,
    CredentialStatements,
    IdStatement,
    VerifiablePresentation,
} from '@concordium/web-sdk';
import { InjectedMessageHandler, MessageType } from '@messaging';
import { parse } from '@shared/utils/payload-helpers';
import { walletApi } from '@wallet-api';

jest.mock('@concordium/common-sdk/lib/GRPCClient', () => ({ ConcordiumGRPCClient: jest.fn() }));
jest.mock('@wallet-api/gRPC-transport', () => ({ BWGRPCTransport: jest.fn() }));

const challenge = 'ab'.repeat(32);
const account = AccountAddress.fromBuffer(new ArrayBuffer(32));
const options: IdStatement[] = [
    [{ type: 'AttributeInSet', attributeTag: 'idDocType', set: ['1'] }],
    [{ type: 'AttributeInRange', attributeTag: 'idDocExpiresAt', lower: '20270101', upper: '20991231' }],
];
const groups: CredentialStatements[] = [
    [{ idQualifier: { type: 'cred', issuers: [0] }, statement: options[0] }],
    [
        {
            idQualifier: { type: 'sci', issuers: [ContractAddress.create(42n)] },
            statement: [{ type: 'AttributeInRange', attributeTag: 'certificationLevel', lower: 3n, upper: 7n }],
        },
    ],
];
afterEach(() => {
    jest.restoreAllMocks();
});
it('sends one account-bound ID request and preserves the original challenge and selected index', async () => {
    const result = { alternativeIndex: 1, proof: { credential: 'test' } };
    const send = jest
        .spyOn(InjectedMessageHandler.prototype, 'sendMessage')
        .mockResolvedValue({ success: true, result });
    await expect(walletApi.requestIdProofAnyOf(account, options, challenge)).resolves.toEqual(result);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(MessageType.IdProof, {
        accountAddress: AccountAddress.toBase58(account),
        challenge,
        anyOf: options,
    });
});
it('serializes Web3 ID alternatives together and reconstructs the normal SDK presentation', async () => {
    const proof = JSON.stringify({
        presentationContext: challenge,
        type: 'VerifiablePresentation',
        verifiableCredential: [],
        proof: {},
    });
    const send = jest
        .spyOn(InjectedMessageHandler.prototype, 'sendMessage')
        .mockResolvedValue({ success: true, result: { alternativeIndex: 1, proof } });
    const result = await walletApi.requestVerifiablePresentationAnyOf(challenge, groups);
    expect(send).toHaveBeenCalledTimes(1);
    const [type, payload] = send.mock.calls[0];
    expect(type).toBe(MessageType.Web3IdProof);
    expect(payload).toMatchObject({ version: 0, challenge });
    expect(payload).not.toHaveProperty('accountAddress');
    expect(parse(payload.anyOf)).toEqual(groups);
    expect(result.alternativeIndex).toBe(1);
    expect(result.proof).toBeInstanceOf(VerifiablePresentation);
    expect(result.proof.presentationContext).toBe(challenge);
});
it('treats rejection as final for both APIs without retrying another option', async () => {
    const send = jest
        .spyOn(InjectedMessageHandler.prototype, 'sendMessage')
        .mockResolvedValue({ success: false, message: 'Rejected' });
    await expect(walletApi.requestIdProofAnyOf(account, options, challenge)).rejects.toThrow('Rejected');
    expect(send).toHaveBeenCalledTimes(1);
    send.mockClear();
    await expect(walletApi.requestVerifiablePresentationAnyOf(challenge, groups)).rejects.toThrow('Rejected');
    expect(send).toHaveBeenCalledTimes(1);
});

it.each([account, AccountAddress.toBase58(account)])(
    'forwards an explicit payer in Base58 without changing the request (%#)',
    async (payer) => {
        const send = jest
            .spyOn(InjectedMessageHandler.prototype, 'sendMessage')
            .mockResolvedValue({ success: false, message: 'Rejected' });
        const alternatives = [[groups[0][0]], [groups[0][0], groups[1][0]]];
        await expect(walletApi.requestVerifiablePresentationAnyOf(challenge, alternatives, payer)).rejects.toThrow(
            'Rejected'
        );
        expect(send).toHaveBeenCalledTimes(1);
        const [type, payload] = send.mock.calls[0];
        expect(type).toBe(MessageType.Web3IdProof);
        expect(payload).toMatchObject({ version: 0, challenge, accountAddress: AccountAddress.toBase58(account) });
        expect(parse(payload.anyOf)).toEqual(alternatives);
    }
);

it('does not silently drop an invalid address or send an unbound request', async () => {
    const send = jest.spyOn(InjectedMessageHandler.prototype, 'sendMessage');
    await expect(walletApi.requestVerifiablePresentationAnyOf(challenge, groups, '')).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
});
