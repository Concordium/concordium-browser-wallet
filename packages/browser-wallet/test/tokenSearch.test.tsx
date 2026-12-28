import React from 'react';
import { createRoot } from 'react-dom/client';
import type { FetchTokensResponse } from '@popup/pages/Account/Tokens/ManageTokens/utils';
import useTokenSearch from '@popup/popupX/pages/ManageTokens/useTokenSearch';

const { act } = jest.requireActual<{ act: (cb: () => void | Promise<void>) => void | Promise<void> }>(
    'react-dom/test-utils'
);
const client = {};
const page = (id: string, pageId = 1) => ({ hasMore: true, tokens: [{ id, pageId, balance: 1n, metadataLink: '' }] });
const fetchPage = jest.fn<Promise<FetchTokensResponse>, [number?]>();
let current: ReturnType<typeof useTokenSearch>;
function View({ query, account, network }: { query: string; account: string; network: object }) {
    current = useTokenSearch(account, network, query, fetchPage);
    return null;
}
let root: ReturnType<typeof createRoot>;
function show(query: string, account = 'A', network = client) {
    act(() => root.render(<View account={account} network={network} query={query} />));
}
const wait = async () => {
    await act(async () => {
        jest.advanceTimersByTime(500);
    });
};
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    jest.useFakeTimers();
    fetchPage.mockReset();
    root = createRoot(document.createElement('div'));
});
afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
it('debounces typing and immediately removes stale same-size results', async () => {
    fetchPage.mockResolvedValueOnce(page('A')).mockResolvedValueOnce(page('B'));
    ['1', '12', '123', '1234'].forEach((query) => show(query));
    expect(fetchPage).not.toHaveBeenCalled();
    await wait();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(current.page?.tokens[0].id).toBe('A');
    show('B');
    expect(current.page).toBeUndefined();
    await wait();
    expect(current.page?.tokens[0].id).toBe('B');
    show('');
    await wait();
    expect(current.page).toBeUndefined();
    expect(fetchPage).toHaveBeenCalledTimes(2);
});
it.each(['query', 'account', 'network'])('ignores an obsolete page after a %s change', async (kind) => {
    let finish!: (value: FetchTokensResponse) => void;
    fetchPage
        .mockResolvedValueOnce(page('first'))
        .mockReturnValueOnce(
            new Promise((r) => {
                finish = r;
            })
        )
        .mockResolvedValueOnce(page('current'));
    show('1');
    await wait();
    act(() => {
        current.next();
        current.next();
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
    show(kind === 'query' ? '2' : '1', kind === 'account' ? 'B' : 'A', kind === 'network' ? {} : client);
    await wait();
    await act(async () => {
        finish(page('late', 2));
    });
    expect(current.page?.tokens.map((t) => t.id)).toEqual(['current']);
});
it('keeps the first page on error and retries the same cursor', async () => {
    fetchPage
        .mockResolvedValueOnce(page('A', 8))
        .mockRejectedValueOnce(Error('offline'))
        .mockResolvedValueOnce(page('B', 9));
    show('1');
    await wait();
    await act(async () => {
        current.next();
    });
    expect(current.page?.error).toBeDefined();
    expect(current.page?.tokens).toHaveLength(1);
    await act(async () => {
        current.next();
    });
    expect(fetchPage.mock.calls).toEqual([[undefined], [8], [8]]);
    expect(current.page?.tokens.map((t) => t.id)).toEqual(['A', 'B']);
});
