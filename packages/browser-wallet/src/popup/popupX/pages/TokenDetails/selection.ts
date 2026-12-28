import type { AccountTokenDetails } from '@popup/pages/Account/Tokens/utils';

// CIS-2 allows the empty token ID. Preserve it explicitly, including on the raw metadata page.
export function tokenQuery(id: string) {
    return `?${  new URLSearchParams({ tokenId: id }).toString()}`;
}

export function selectContractToken(tokens: AccountTokenDetails[], contractIndex: string, query: URLSearchParams) {
    const ids = query.getAll('tokenId');
    const matching = tokens.filter(
        (t) => t.contractIndex === contractIndex && !t.metadata.unique && !t.metadata.isHidden
    );
    // Old links only identified the contract. Never guess when more than one token could match.
    if (!ids.length) return matching.length === 1 ? matching[0] : undefined;
    if (ids.length !== 1) return undefined;
    return matching.find((t) => t.id === ids[0]);
}
