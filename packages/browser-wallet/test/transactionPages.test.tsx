import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { getTransactions } from '@popup/shared/utils/wallet-proxy';
import useTransactionPages from '@popup/popupX/pages/TransactionLog/useTransactionPages';

jest.mock('@popup/shared/utils/wallet-proxy', () => ({ getTransactions: jest.fn() }));
jest.mock('@popup/popupX/shared/utils/helpers', () => ({ decodeMemo: (memo: string) => memo }));

// This workspace pins React 18.2 and only provides declarations for react-dom/client.
const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');

const request = getTransactions as jest.Mock;
const onError = jest.fn();
let root: Root;
let state: ReturnType<typeof useTransactionPages>;
function History({ address, network }: { address: string; network: string }) {
    state = useTransactionPages(address, network, onError);
    return null;
}
const show = (address = 'A', network = 'main') =>
    act(async () => {
        root.render(<History address={address} network={network} />);
    });
const page = (id: number, full = false) => ({ transactions: [{ id, transactionHash: String(id) }], full });

beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    root = createRoot(document.createElement('div'));
    request.mockReset();
    onError.mockClear();
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

it('distinguishes an initial error from empty activity and retries the first page', async () => {
    request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ transactions: [], full: false });
    await show();
    expect(state).toMatchObject({ loading: false, error: true, hasNextPage: false, transactions: [] });
    await act(() => state.loadNextPage());
    expect(request.mock.calls.map((call) => call[3].from)).toEqual([undefined, undefined]);
    expect(state).toMatchObject({ loading: false, error: false, hasNextPage: false, transactions: [] });
});

it('keeps previously loaded rows and retries the same cursor only once', async () => {
    request
        .mockResolvedValueOnce(page(20, true))
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(page(19));
    await show();
    await act(() => state.loadNextPage());
    expect(state.error).toBe(true);
    expect(state.hasNextPage).toBe(false);
    expect(state.transactions).toEqual(page(20).transactions);
    await act(async () => {
        await Promise.all([state.loadNextPage(), state.loadNextPage()]);
    });
    expect(request.mock.calls.map((call) => call[3].from)).toEqual([undefined, 20, 20]);
    expect(state.transactions.map((tx) => tx.id)).toEqual([20, 19]);
    expect(state.error).toBe(false);
});

it.each([
    ['B', 'main'],
    ['A', 'test'],
])('discards the old request after switching to %s on %s', async (address, network) => {
    const finish = jest.fn<void, []>();
    request
        .mockReturnValueOnce(
            new Promise((resolve) => {
                finish.mockImplementation(() => resolve(page(1)));
            })
        )
        .mockResolvedValueOnce(page(2));
    await show();
    await show(address, network);
    expect(request.mock.calls[0][3].signal.aborted).toBe(true);
    await act(async () => {
        finish();
    });
    expect(state.transactions).toEqual(page(2).transactions);
    expect(state.error).toBe(false);
});

it('ignores a failed balance refresh after leaving the account', async () => {
    const fail = jest.fn<void, []>();
    request
        .mockResolvedValueOnce(page(1))
        .mockReturnValueOnce(
            new Promise((_, reject) => {
                fail.mockImplementation(() => reject(new Error('offline')));
            })
        )
        .mockResolvedValueOnce(page(2));
    await show();
    const refreshing = state.refresh();
    await show('B');
    fail();
    await refreshing;
    expect(request.mock.calls[1][3].signal.aborted).toBe(true);
    expect(onError).not.toHaveBeenCalled();
    expect(state.transactions).toEqual(page(2).transactions);
});

it('keeps an older page that finished while a balance refresh was in flight', async () => {
    const finish = jest.fn<void, []>();
    request
        .mockResolvedValueOnce(page(20, true))
        .mockReturnValueOnce(
            new Promise((resolve) => {
                finish.mockImplementation(() => resolve(page(21)));
            })
        )
        .mockResolvedValueOnce(page(19));
    await show();
    const refreshing = state.refresh();
    await act(() => state.loadNextPage());
    await act(async () => {
        finish();
        await refreshing;
    });
    expect(state.transactions.map((tx) => tx.id)).toEqual([21, 20, 19]);
});
