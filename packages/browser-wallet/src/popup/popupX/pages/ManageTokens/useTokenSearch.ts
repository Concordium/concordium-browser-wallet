import { useEffect, useMemo, useRef, useState } from 'react';
import type { FetchTokensResponse, TokenWithPageID } from '@popup/pages/Account/Tokens/ManageTokens/utils';

type Page = { tokens: TokenWithPageID[]; hasMore: boolean; error?: string; loading: boolean };
type Fetch = (cursor?: number) => Promise<FetchTokensResponse | string>;

// The first page and every later page belong to one search. A new scope invalidates old
// results immediately, including when two contracts have the same number of tokens.
export default function useTokenSearch(account: string, client: object, query: string, fetchPage: Fetch) {
    const scope = useMemo(() => ({ account, client, query }), [account, client, query]);
    const [result, setResult] = useState<{ scope: typeof scope; page: Page }>();
    const active = useRef<typeof scope>();
    const load = useRef<() => void>();
    useEffect(() => {
        if (!query) return undefined;
        active.current = scope;
        let busy = false;
        let page: Page = { tokens: [], hasMore: false, loading: true };
        const request = async () => {
            if (busy || active.current !== scope) return;
            busy = true;
            setResult({ scope, page: { ...page, loading: true, error: undefined } });
            try {
                const cursor = page.tokens[page.tokens.length - 1]?.pageId;
                const response = await fetchPage(cursor);
                if (active.current !== scope) return;
                if (typeof response === 'string') {
                    page = { ...page, loading: false, error: response };
                } else {
                    const ids = new Set(page.tokens.map((t) => t.id));
                    const tokens = [...page.tokens, ...response.tokens.filter((t) => !ids.has(t.id))];
                    page = { tokens, loading: false, hasMore: response.hasMore && tokens.length > page.tokens.length };
                }
            } catch {
                page = { ...page, loading: false, error: '' };
            } finally {
                busy = false;
                if (active.current === scope) setResult({ scope, page });
            }
        };
        load.current = request;
        const timer = setTimeout(request, 500);
        return () => {
            clearTimeout(timer);
            active.current = undefined;
            load.current = undefined;
        };
    }, [scope]);
    const page = result?.scope === scope ? result.page : undefined;
    return {
        scope,
        page,
        next: () => {
            if (active.current === scope) load.current?.();
        },
    };
}
