import {
    AccountAddress,
    AccountCredentialStatement,
    ContractAddress,
    IdStatement,
    VerifiableCredentialStatement,
} from '@concordium/web-sdk';
import { MessageType, WalletMessage } from '@messaging';
import { runIfValidProof } from '@background/id-proof';
import { isAgeProof, runIfValidWeb3IdProof } from '@background/web3Id';
import { stringify } from '@wallet-api/util';
import { parse } from '@shared/utils/payload-helpers';
import { canProveStatement } from '@shared/utils/proof-helpers';
import {
    ConfirmedIdentity,
    VerifiableCredential,
    VerifiableCredentialStatus,
    WalletCredential,
} from '@shared/storage/types';
import {
    getViableAccountCredentialsForStatement,
    getViableWeb3IdCredentialsForStatement,
} from '@popup/popupX/pages/prompts/VerifiablePresentationRequest/utils';

jest.mock('@shared/storage/access', () => ({}));
jest.mock('@shared/storage/update', () => ({}));
jest.mock('@shared/constants/networkConfiguration', () => ({}));
jest.mock('@shared/utils/log-helpers', () => ({}));
jest.mock('@popup/shared/message-handler', () => ({}));
jest.mock('@background/message-handler', () => ({}));
jest.mock('@background/window-management', () => ({}));
jest.mock('@popup/pages/IdProofRequest/DisplayStatement/utils', () => ({ isAgeStatement: () => true }));
jest.mock('wallet-common-helpers', () => jest.requireActual('../src/wallet-common-helpers/utils/basicHelpers'));

const challenge = '01'.repeat(32);
const idOptions = (['countryOfResidence', 'nationality', 'idDocIssuer'] as const).map(
    (attributeTag): IdStatement => [
        { type: 'AttributeInRange', attributeTag: 'dob', lower: '18000101', upper: '20080101' },
        { type: 'AttributeInSet', attributeTag, set: ['DK'] },
    ]
);
const accountOptions = idOptions.map(
    (statement): AccountCredentialStatement => ({
        idQualifier: { type: 'cred', issuers: [7] },
        statement,
    })
);
const member: VerifiableCredentialStatement = {
    idQualifier: { type: 'sci', issuers: [ContractAddress.create(42n)] },
    statement: [
        { type: 'AttributeInRange', attributeTag: 'membershipLevel', lower: 3n, upper: 9n },
        { type: 'AttributeNotInSet', attributeTag: 'division', set: ['guest'] },
    ],
};
const alternative = [[accountOptions[0]], [accountOptions[1], member]];
function id(payload: object) {
    return runIfValidProof(new WalletMessage(MessageType.IdProof, { challenge, ...payload }), {});
}
function web(payload: object) {
    return runIfValidWeb3IdProof(new WalletMessage(MessageType.Web3IdProof, { version: 0, challenge, ...payload }), {});
}
describe('alternative request validation', () => {
    it('accepts all three ID alternatives and mixed issuer-defined Web3 ID predicates with bigint bounds', async () => {
        await expect(id({ anyOf: idOptions })).resolves.toEqual({ run: true });
        await expect(web({ anyOf: stringify(alternative) })).resolves.toEqual({ run: true });
        expect(parse(stringify(alternative))[1][1].statement[0].lower).toBe(3n);
    });

    it('also accepts SDK predicates outside the age and residence example', async () => {
        const anyOf: IdStatement[] = [
            [{ type: 'AttributeNotInSet', attributeTag: 'legalCountry', set: ['DK'] }],
            [{ type: 'AttributeInRange', attributeTag: 'idDocExpiresAt', lower: '20270101', upper: '20991231' }],
        ];
        await expect(id({ anyOf })).resolves.toEqual({ run: true });
    });
    it('leaves the single-statement APIs and age shortcut intact', async () => {
        await expect(id({ statement: idOptions[0] })).resolves.toEqual({ run: true });
        await expect(web({ statements: stringify([accountOptions[0]]) })).resolves.toEqual({ run: true });
        const age = {
            version: 0,
            statements: stringify([{ ...accountOptions[0], statement: [idOptions[0][0]] }]),
            verificationRequestV1: '',
        };
        expect(isAgeProof(age)).toBe(true);
        expect(isAgeProof({ ...age, anyOf: stringify(alternative) })).toBe(false);
    });

    it.each([
        { anyOf: [] },
        { anyOf: [idOptions[0], []] },
        { anyOf: Array(9).fill(idOptions[0]) },
        { anyOf: [idOptions[0], [idOptions[0][0], idOptions[0][0]]] },
        { anyOf: idOptions, statement: idOptions[0] },
        { anyOf: idOptions, challenge: 'not-hex' },
        { anyOf: [idOptions[0], [{ type: 'RevealAttribute', attributeTag: 'dob' }]] },
    ])('rejects malformed, ambiguous or disclosing ID requests (%#)', async (payload) => {
        await expect(id(payload)).resolves.toMatchObject({ run: false });
    });

    it.each([
        { anyOf: '{' },
        { anyOf: '[]' },
        { anyOf: stringify([[member], []]) },
        { anyOf: stringify(alternative), challenge: '23' },
        { anyOf: stringify(alternative), statements: stringify([member]) },
        { anyOf: stringify(alternative), version: 1, verificationRequestV1: '{}' },
        { anyOf: stringify([[member], [{ ...member, source: ['identityCredential'] }]]) },
        { anyOf: stringify([[member], [{ ...member, idQualifier: { type: 'sci', issuers: [] } }]]) },
        { anyOf: stringify([[member], [{ ...member, idQualifier: { type: 'unknown', issuers: [7] } }]]) },
        {
            anyOf: stringify([
                [member],
                [{ ...member, statement: [{ type: 'RevealAttribute', attributeTag: 'name' }] }],
            ]),
        },
        {
            anyOf: stringify([
                [member],
                [{ ...member, statement: [{ type: 'AttributeInSet', attributeTag: 'level', set: 'GOLD' }] }],
            ]),
        },
        {
            anyOf: stringify([
                [member],
                [{ ...member, statement: [{ type: 'AttributeInSet', attributeTag: 'level', set: [-1n] }] }],
            ]),
        },
    ])('rejects the whole presentation if any option is invalid (%#)', async (payload) => {
        await expect(web(payload)).resolves.toMatchObject({ run: false });
    });
});

function identity(chosenAttributes: Record<string, string>, index = 0) {
    return {
        index,
        providerIndex: 7,
        idObject: { value: { attributeList: { chosenAttributes } } },
    } as unknown as ConfirmedIdentity;
}
describe('matching complete policies', () => {
    it.each([
        ['countryOfResidence', 0],
        ['nationality', 1],
        ['idDocIssuer', 2],
    ] as const)('keeps the age constraint when only %s is available', (field, index) => {
        const match = (dob: string) =>
            idOptions.findIndex((option) =>
                option.every((s) => canProveStatement(s, identity({ dob, [field]: 'DK' })))
            );
        expect(match('19990101')).toBe(index);
        expect(match('20080101')).toBe(-1);
    });
    it('cannot combine age on one identity with nationality on another, or accept the wrong issuer', () => {
        const credentials = [0, 1].map((identityIndex) => ({ identityIndex, providerIndex: 7 } as WalletCredential));
        const ids = [identity({ dob: '19900101' }), identity({ nationality: 'DK' }, 1)];
        const match = (statement: AccountCredentialStatement) =>
            getViableAccountCredentialsForStatement(statement, ids, credentials);
        expect(match(accountOptions[1])).toEqual([]);
        ids[1] = identity({ dob: '19900101', nationality: 'DK' }, 1);
        expect(match(accountOptions[0])).toEqual([]);
        expect(match(accountOptions[1])).toEqual([credentials[1]]);
        expect(match({ ...accountOptions[1], idQualifier: { type: 'cred', issuers: [8] } })).toEqual([]);
    });
    it('requires a single active credential from an allowed contract to satisfy both custom Web3 ID predicates', () => {
        const vc = {
            id: 'membership',
            issuer: 'did:ccd:mainnet:sci:42:0/issuer',
            credentialSubject: { attributes: { membershipLevel: 5n, division: 'open' } },
        } as unknown as VerifiableCredential;
        const match = (status: VerifiableCredentialStatus) =>
            getViableWeb3IdCredentialsForStatement(member, [vc], { membership: status });
        expect(match(VerifiableCredentialStatus.Active)).toEqual([vc]);
        expect(match(VerifiableCredentialStatus.Revoked)).toEqual([]);
        expect(match(VerifiableCredentialStatus.Expired)).toEqual([]);
        vc.credentialSubject.attributes.division = 'guest';
        expect(match(VerifiableCredentialStatus.Active)).toEqual([]);
        vc.credentialSubject.attributes.division = 'open';
        vc.issuer = 'did:ccd:mainnet:sci:42:1/issuer';
        expect(match(VerifiableCredentialStatus.Active)).toEqual([]);
    });
});

describe('account-bound presentation policies', () => {
    const accountAddress = AccountAddress.toBase58(AccountAddress.fromBuffer(new ArrayBuffer(32)));
    it('accepts account and mixed Web3 ID options for one account', async () => {
        await expect(web({ accountAddress, anyOf: stringify(alternative) })).resolves.toEqual({ run: true });
    });
    it('does not permit falling back to an option with no account claim', async () => {
        const anyOf = stringify([...alternative, [member]]);
        await expect(web({ accountAddress, anyOf })).resolves.toMatchObject({ run: false });
        await expect(web({ anyOf })).resolves.toEqual({ run: true });
    });
    it.each([null, 14, '', 'invalid'])(
        'rejects malformed account addresses in extension messages (%#)',
        async (invalid) => {
            await expect(web({ accountAddress: invalid, anyOf: stringify(alternative) })).resolves.toMatchObject({
                run: false,
            });
        }
    );
    it('cannot silently ignore an address on the single-request route', async () => {
        await expect(web({ accountAddress, statements: stringify(alternative[0]) })).resolves.toMatchObject({
            run: false,
        });
    });
});
