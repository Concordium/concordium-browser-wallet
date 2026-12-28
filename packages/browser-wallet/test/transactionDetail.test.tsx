import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserWalletTransaction, TransactionStatus } from '@popup/shared/utils/transaction-history-types';
import TransactionAmount from '@popup/popupX/pages/TransactionLog/TransactionAmount';
import useTransactionDetail from '@popup/popupX/pages/TransactionLog/TransactionDetails/useTransactionDetail';

jest.mock('@popup/shared/utils/transaction-history-types', () => ({
    TransactionStatus: { Pending: 1, Finalized: 2, Failed: 3 },
}));
jest.mock('@popup/popupX/shared/Text', () => ({ Label: 'span' }));
jest.mock('wallet-common-helpers', () => ({ displayAsCcd: (v: bigint) => String(v) }));
jest.mock('@popup/popupX/pages/TransactionLog/util', () => ({ hasAmount: () => true }));
const { act } = jest.requireActual<{ act: (cb: () => void | Promise<void>) => void | Promise<void> }>(
    'react-dom/test-utils'
);
let element: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    element = document.createElement('div');
    root = createRoot(element);
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
function Detail({ load }: { load: () => Promise<string> }) {
    const { value, loading, retry } = useTransactionDetail(load);
    if (loading) return <span>waiting</span>;
    return (
        <button type="button" onClick={retry}>
            {value ?? 'retry'}
        </button>
    );
}
it('allows retry after lookup failure', async () => {
    const load = jest.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce('details');
    await act(async () => {
        root.render(<Detail load={load} />);
    });
    expect(element.textContent).toBe('retry');
    await act(async () => {
        element.querySelector('button')!.click();
    });
    expect(element.textContent).toBe('details');
    expect(load).toHaveBeenCalledTimes(2);
});
it('ignores a late result after changing account, transaction or network', async () => {
    let finish!: (s: string) => void;
    const slow = () =>
        new Promise<string>((r) => {
            finish = r;
        });
    await act(async () => {
        root.render(<Detail load={slow} />);
    });
    expect(element.textContent).toBe('waiting');
    await act(async () => {
        root.render(<Detail load={async () => 'new'} />);
    });
    await act(async () => {
        finish('old');
    });
    expect(element.textContent).toBe('new');
});
it.each([
    ['A', TransactionStatus.Pending, 10n, '-10'],
    ['A', TransactionStatus.Pending, -10n, '-10'],
    ['B', TransactionStatus.Pending, 10n, '10'],
    ['A', TransactionStatus.Finalized, -10n, '-10'],
    ['A', TransactionStatus.Failed, 10n, ''],
] as const)('renders the correct sign from %s (%#)', (fromAddress, status, amount, expected) => {
    const transaction = { fromAddress, status, amount } as BrowserWalletTransaction;
    act(() => root.render(<TransactionAmount accountAddress="A" transaction={transaction} />));
    expect(element.textContent).toBe(expected);
});
