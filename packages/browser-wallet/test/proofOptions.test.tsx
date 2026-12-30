import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ConcordiumGRPCClient } from '@concordium/web-sdk';
import {
    CreationStatus,
    VerifiableCredential,
    VerifiableCredentialStatus,
    WalletCredential,
} from '@shared/storage/types';
import { getVerifiableCredentialStatus } from '@shared/utils/verifiable-credential-helpers';
import { approvedProof, ProofOptions } from '@popup/shared/ProofOptions';
import {
    usePresentationAccounts,
    usePresentationSelection,
    usePresentationStatuses,
} from '@popup/shared/utils/usePresentationSelection';

jest.mock('@shared/utils/verifiable-credential-helpers', () => ({ getVerifiableCredentialStatus: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');

let container: HTMLDivElement;
let root: Root;
let review: ReturnType<typeof usePresentationSelection<string, string>>;
const groups = [['a'], ['b', 'c'], ['d']];
function Request({ candidates, single = false }: { candidates: string[][][]; single?: boolean }) {
    review = usePresentationSelection(groups, candidates, !single, (id) => id);
    return <ProofOptions choice={review.choice} disabled={false} />;
}
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

it('skips incomplete alternatives and returns just the approved option at its original index', () => {
    act(() => root.render(<Request candidates={[[[]], [['B'], []], [['D']]]} />));
    expect(review.canProve).toBe(true);
    expect(review.statements).toEqual(['d']);
    expect(review.ids).toEqual(['D']);
    expect(approvedProof('proof', review.choice)).toEqual({ alternativeIndex: 2, proof: 'proof' });
});
it('allows a different complete option in the same prompt and clears the previous review', () => {
    act(() => root.render(<Request candidates={[[[]], [['B', 'other'], ['C']], [['D']]]} />));
    expect(review.statements).toEqual(['b', 'c']);
    act(() => review.setChosenId('other'));
    act(() => review.setCurrentStatementIndex(1));
    expect(review.ids).toEqual(['other', 'C']);
    act(() => review.setCurrentStatementIndex(0));
    const select = container.querySelector('select')!;
    expect(Array.from(select.options, (option) => option.value)).toEqual(['1', '2']);
    const original = review.choice;
    act(() => {
        select.value = '2';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(review.ids).toEqual(['D']);
    expect(review.currentStatementIndex).toBe(0);
    expect(approvedProof('first', original)).toEqual({ alternativeIndex: 1, proof: 'first' });
    expect(approvedProof('other', review.choice)).toEqual({ alternativeIndex: 2, proof: 'other' });
    act(() => review.choice?.select(1));
    expect(review.ids).toEqual(['B', 'C']);
});
it('blocks an unsatisfied request without giving the site a list of failing alternatives', () => {
    act(() => root.render(<Request candidates={[[[]], [[], ['C']], [[]]]} />));
    expect(review.canProve).toBe(false);
    expect(container.textContent).toBe('none');
    expect(() => approvedProof('proof', review.choice)).toThrow();
});
it('starts over when a credential disappears and does not reuse the previous display state', () => {
    act(() => root.render(<Request candidates={[[[]], [['B'], ['C']], [[]]]} />));
    act(() => review.setCurrentStatementIndex(1));
    act(() => review.onDisplay(review.displayKey));
    expect(review.displayed).toBe(true);
    act(() => root.render(<Request candidates={[[[]], [['B'], ['different']], [[]]]} />));
    expect(review.currentStatementIndex).toBe(0);
    expect(review.displayed).toBe(false);
    expect(review.ids).toEqual(['B', 'different']);
});
it('keeps a single request strict and leaves its result unwrapped', () => {
    act(() => root.render(<Request single candidates={[[[]], [['B'], ['C']], [['D']]]} />));
    expect(review.canProve).toBe(false);
    expect(review.choice).toBeUndefined();
    expect(container.textContent).toBe('');
    expect(approvedProof('proof', review.choice)).toEqual('proof');
});
it('ignores a late active status from the previous network', async () => {
    const credentials = [{ id: 'credential' } as VerifiableCredential];
    const oldClient = {} as ConcordiumGRPCClient;
    const currentClient = {} as ConcordiumGRPCClient;
    let statuses: ReturnType<typeof usePresentationStatuses>;
    let finish: (value: VerifiableCredentialStatus) => void;
    (getVerifiableCredentialStatus as jest.Mock)
        .mockReturnValueOnce(
            new Promise((resolve) => {
                finish = resolve;
            })
        )
        .mockRejectedValueOnce(new Error('offline'));
    function Status({ client }: { client: ConcordiumGRPCClient }) {
        statuses = usePresentationStatuses(client, credentials);
        return null;
    }
    act(() => root.render(<Status client={oldClient} />));
    await act(async () => root.render(<Status client={currentClient} />));
    await act(async () => finish(VerifiableCredentialStatus.Active));
    expect(statuses).toEqual({ credential: VerifiableCredentialStatus.Pending });
});

describe('account selection in the presentation prompt', () => {
    const other = { address: 'other', status: CreationStatus.Confirmed } as WalletCredential;
    const payer = { address: 'payer', status: CreationStatus.Confirmed } as WalletCredential;
    const pending: WalletCredential = { ...payer, status: CreationStatus.Pending, deploymentHash: 'pending' };
    function Prompt({ accountAddress, credentials }: { accountAddress?: string; credentials: WalletCredential[] }) {
        const accounts = usePresentationAccounts(credentials, true, accountAddress);
        const addresses = accounts.map((c) => c.address);
        // Only the other account has residence. Both have nationality and issuer.
        review = usePresentationSelection(
            groups,
            [[addresses.filter((a) => a === 'other')], [addresses, ['member']], [addresses]],
            true,
            (id) => id
        );
        return <ProofOptions choice={review.choice} accountAddress={accountAddress} disabled={false} />;
    }
    it('starts on the payer even when a different account matches an earlier option, including after a switch', () => {
        act(() => root.render(<Prompt credentials={[other, payer]} accountAddress="payer" />));
        expect(review.choice?.available).toEqual([1, 2]);
        expect(review.ids).toEqual(['payer', 'member']);
        expect(review.validCredentials).toEqual([['payer'], ['member']]);
        expect(container.textContent).toContain('account');
        act(() => review.setChosenId('other'));
        expect(review.ids).toEqual(['payer', 'member']);
        act(() => review.choice?.select(2));
        expect(review.ids).toEqual(['payer']);
        expect(approvedProof('ok', review.choice)).toEqual({ alternativeIndex: 2, proof: 'ok' });
    });
    it('blocks approval if the payer disappears or is pending, even when another account qualifies', () => {
        act(() => root.render(<Prompt credentials={[payer, other]} accountAddress="payer" />));
        act(() => root.render(<Prompt credentials={[pending, other]} accountAddress="payer" />));
        expect(review.canProve).toBe(false);
        expect(container.textContent).toContain('noneForAccount');
        expect(container.querySelector('select')).toBeNull();
        expect(() => approvedProof('proof', review.choice)).toThrow();
    });
    it('retains the existing choice of confirmed accounts when no payer is requested', () => {
        act(() => root.render(<Prompt credentials={[other, payer, pending]} />));
        expect(review.ids).toEqual(['other']);
        act(() => review.choice?.select(1));
        expect(review.validCredentials).toEqual([['other', 'payer'], ['member']]);
        act(() => review.setChosenId('payer'));
        expect(review.ids).toEqual(['payer', 'member']);
    });
});
