import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AccountAddress, CredentialStatements, IdStatement } from '@concordium/web-sdk';
import { createPresentationAccess } from '@background/presentation-access';
import { MessageType, WalletMessage, WalletResponse } from '@messaging';
import { CreationStatus } from '@shared/storage/types';
import { walletApi } from '@wallet-api';
import { proofPromptHandlers } from '@popup/shared/ProofOptions';
import FullscreenPromptLayout from '@popup/popupX/page-layouts/FullscreenPromptLayout';
import LegacyLayout from '@popup/page-layouts/FullscreenPromptLayout';
import IdProofRequest from '@popup/popupX/pages/prompts/IdProofRequest';
import LegacyIdProofRequest from '@popup/pages/IdProofRequest';
import VerifiablePresentationRequest from '@popup/popupX/pages/prompts/VerifiablePresentationRequest/VerifiablePresentationRequest';
import Web3ProofRequest from '@popup/pages/Web3ProofRequest';

const address = AccountAddress.toBase58(AccountAddress.fromBuffer(new ArrayBuffer(32)));
const mockCredential = {
    address,
    status: CreationStatus.Confirmed,
    identityIndex: 0,
    providerIndex: 7,
    credId: 'ab'.repeat(48),
};
const attributes = { dob: '19900101', nationality: 'DK' };
const mockIdentity = {
    index: 0,
    providerIndex: 7,
    idObject: { value: { attributeList: { chosenAttributes: attributes } } },
};

jest.mock('@concordium/common-sdk/lib/GRPCClient', () => ({ ConcordiumGRPCClient: jest.fn() }));
jest.mock('@wallet-api/gRPC-transport', () => ({ BWGRPCTransport: jest.fn() }));
jest.mock('@shared/storage/access', () => ({ getGenesisHash: async () => 'mainnet' }));
jest.mock('@shared/utils/network-helpers', () => ({ getNet: () => 'Mainnet' }));
jest.mock('@shared/utils/verifiable-credential-helpers', () => ({}));
jest.mock('@shared/utils/contract-helpers', () => ({}));
jest.mock('@popup/shared/message-handler', () => ({}));
jest.mock('@popup/shared/window-helpers', () => ({ isSpawnedWindow: false }));
jest.mock('@popup/shared/utils/seed-phrase-helpers', () => ({ useDecryptedSeedPhrase: () => undefined }));
jest.mock('@popup/shared/utils/account-helpers', () => ({ useCredential: () => mockCredential }));
jest.mock('@popup/shared/utils/identity-helpers', () => ({
    useConfirmedIdentities: () => ({ value: [mockIdentity] }),
}));
jest.mock('@popup/store/identity', () => ({ identityByAddressAtomFamily: () => ({ value: mockIdentity }) }));
jest.mock('@popup/store/account', () => ({
    get credentialsAtom() {
        return [mockCredential];
    },
}));
jest.mock('@popup/store/verifiable-credential', () => ({
    storedVerifiableCredentialsAtom: { value: [] },
    storedVerifiableCredentialSchemasAtom: { value: [] },
}));
jest.mock('@popup/store/settings', () => ({ grpcClientAtom: {} }));
jest.mock('@popup/state', () => ({}));
jest.mock('jotai', () => ({ useAtomValue: (value: unknown) => value, useSetAtom: jest.fn }));
jest.mock('wallet-common-helpers', () => ({ noOp: () => undefined, useAsyncMemo: () => undefined }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }), Trans: () => null }));
jest.mock('@popup/page-layouts/ExternalRequestLayout', () => 'div');
jest.mock(
    '@popup/popupX/shared/FullscreenNotice',
    () =>
        function HiddenNotice() {
            return null;
        }
);
jest.mock('@popup/popupX/shared/Loader', () => ({ LoaderInline: () => null }));
jest.mock('@popup/popupX/pages/prompts/IdProofRequest/DisplayStatement', () => ({
    DisplaySecretStatement: () => null,
}));
jest.mock('@popup/pages/IdProofRequest/DisplayStatement', () => ({ DisplaySecretStatement: () => null }));
jest.mock('@popup/popupX/pages/prompts/VerifiablePresentationRequest/DisplayStatement', () => ({
    DisplayCredentialStatement: () => null,
}));
jest.mock('@popup/pages/Web3ProofRequest/DisplayStatement', () => ({ DisplayCredentialStatement: () => null }));
jest.mock('@assets/svg/pending-arrows.svg', () => 'span');
jest.mock('@assets/svg/cross.svg', () => 'span');
jest.mock('@assets/svg/arrow_backward.svg', () => 'span');
jest.mock('@assets/svg/arrow_forward.svg', () => 'span');
jest.mock('@assets/svgX/check-circle.svg', () => 'span');
jest.mock('@assets/svgX/close.svg', () => 'span');

const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');
const challenge = 'ab'.repeat(32);
const options = (['countryOfResidence', 'nationality', 'idDocIssuer'] as const).map(
    (attributeTag): IdStatement => [
        { type: 'AttributeInRange', attributeTag: 'dob', lower: '18000101', upper: '20080101' },
        { type: 'AttributeInSet', attributeTag, set: ['DK'] },
    ]
);
const groups = options.map(
    (statement): CredentialStatements => [{ idQualifier: { type: 'cred', issuers: [7] }, statement }]
);
const sender = { url: 'https://example.org/proof' };
const message = 'Proof generation was rejected';

beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});
afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

// Bridge the injected API to the real prompt in memory. The wallet has to wait for a click
// in both cases, even when it already knows that none of the alternatives can be proved.
async function reject(legacy: boolean, presentation: boolean, eligible: boolean) {
    attributes.nationality = eligible ? 'DK' : 'SE';
    const container = document.createElement('div');
    const root = createRoot(container);
    const respond = jest.fn();
    const post = jest.spyOn(window, 'postMessage').mockImplementation(() => undefined);
    const allowed = async () => ({ run: true } as const);
    const access = createPresentationAccess(allowed, allowed);
    const result = presentation
        ? walletApi.requestVerifiablePresentationAnyOf(challenge, groups, address)
        : walletApi.requestIdProofAnyOf(address, options, challenge);
    const [[request]] = post.mock.calls;
    expect(request).toBeInstanceOf(WalletMessage);
    expect(request.messageType).toBe(presentation ? MessageType.Web3IdProof : MessageType.IdProof);
    expect(request.payload.accountAddress).toBe(address);
    if (presentation) {
        expect(await access.check(request, sender)).toEqual({ run: true });
    }
    const state = { payload: { ...request.payload, ...sender } };
    const Presentation = legacy ? Web3ProofRequest : VerifiablePresentationRequest;
    const Id = legacy ? LegacyIdProofRequest : IdProofRequest;
    const handlers = proofPromptHandlers(respond);
    const prompt = presentation ? <Presentation {...handlers} /> : <Id {...handlers} />;
    try {
        await act(async () => {
            root.render(
                <MemoryRouter initialEntries={[{ pathname: '/proof', state }]}>
                    {legacy ? (
                        <Routes>
                            <Route element={<LegacyLayout />}>
                                <Route path="/proof" element={prompt} />
                            </Route>
                        </Routes>
                    ) : (
                        <FullscreenPromptLayout>{prompt}</FullscreenPromptLayout>
                    )}
                </MemoryRouter>
            );
        });
        expect(respond).not.toHaveBeenCalled();
        expect(container.textContent).toContain(eligible ? 'option' : 'none');
        expect(container.querySelector('[role="status"]') !== null).toBe(!eligible);
        const button = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent === 'reject' || b.classList.contains('web3-id-proof-request__reject-button')
        );
        expect(button).toBeDefined();
        act(() => button!.click());
        expect(respond).toHaveBeenCalled();
        respond.mock.calls.forEach(([response]) => expect(response).toStrictEqual({ success: false, message }));
        const [[response]] = respond.mock.calls;
        const payload = presentation ? await access.respond(response, request, sender) : response;
        expect(payload).toStrictEqual({ success: false, message });
        window.dispatchEvent(new MessageEvent('message', { data: new WalletResponse(request, payload) }));
        await expect(result).rejects.toThrow(message);
        expect(post).toHaveBeenCalledTimes(1);
        const error = await result.catch((reason: unknown) => reason);
        expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
        expect(Reflect.ownKeys(error as Error)).toEqual(Reflect.ownKeys(new Error(message)));
        return { name: (error as Error).name, message: (error as Error).message };
    } finally {
        act(() => root.unmount());
        post.mockRestore();
    }
}

it.each<[string, boolean, boolean]>([
    ['presentation', false, true],
    ['legacy presentation', true, true],
    ['ID', false, false],
    ['legacy ID', true, false],
])('returns the same plain error for Reject and no eligible alternative (%s)', async (_, legacy, presentation) => {
    const declined = await reject(legacy, presentation, true);
    const unavailable = await reject(legacy, presentation, false);
    expect(declined).toStrictEqual({ name: 'Error', message });
    expect(unavailable).toStrictEqual(declined);
});
