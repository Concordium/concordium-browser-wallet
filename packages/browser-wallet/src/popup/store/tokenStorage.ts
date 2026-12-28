import { PLT } from '@shared/constants/token';
import { ChromeStorageKey, TokenIdAndMetadata, TokenMetadata, TokenStorage } from '@shared/storage/types';

type Metadata = Record<string, TokenMetadata>;
type AccountTokens = Record<string, Record<string, TokenStorage[]>>;
type TokenChange = { type: 'replace' | 'discover'; tokens: TokenIdAndMetadata[] } | { type: 'remove'; tokenId: string };

export function readToken(token: TokenStorage, cache: Metadata): TokenIdAndMetadata {
    const { id, metadataLink, preferences } = token;
    // Older installations kept these preferences in shared metadata. Use the legacy defaults
    // until this particular account saves its own choices, including an explicit unhide.
    const { isHidden, addedAt, ...details } = cache[metadataLink] ?? {};
    return { id, metadataLink, metadata: { ...details, ...(preferences ?? { isHidden, addedAt }) } };
}

export async function saveTokens(genesisHash: string, address: string, contract: string, change: TokenChange) {
    // All wallet windows share these two storage keys. Re-read inside the lock so slow discovery
    // cannot replace a manual edit, and let the existing storage listeners refresh both atoms.
    await navigator.locks.request('concordium_account_tokens', async () => {
        const { Tokens, TokenMetadata: metadataKey, NetworkConfiguration, SelectedAccount } = ChromeStorageKey;
        const data = await chrome.storage.local.get([Tokens, metadataKey, NetworkConfiguration, SelectedAccount]);
        if (data[NetworkConfiguration]?.genesisHash !== genesisHash) {
            if (change.type === 'discover') return;
            throw new Error('The network changed while updating tokens');
        }
        if (change.type === 'discover' && data[SelectedAccount] !== address) return;

        const networks: Record<string, AccountTokens> = data[Tokens] ?? {};
        const accounts = networks[genesisHash] ?? {};
        const collections = accounts[address] ?? {};
        const current = collections[contract] ?? [];
        const cache: Metadata = { ...data[metadataKey] };
        const storeToken = ({ id, metadataLink, metadata }: TokenIdAndMetadata): TokenStorage => {
            const { isHidden, addedAt, ...details } = metadata;
            // Do not overwrite the defaults still used by other accounts or networks.
            const legacy = cache[metadataLink];
            cache[metadataLink] = { ...details, isHidden: legacy?.isHidden, addedAt: legacy?.addedAt };
            return { id, metadataLink, preferences: { isHidden, addedAt } };
        };

        let next: TokenStorage[];
        if (change.type === 'remove') {
            if (contract === PLT) {
                next = current.map((token) => {
                    if (token.id !== change.tokenId) return token;
                    const { addedAt } = readToken(token, cache).metadata;
                    return { ...token, preferences: { addedAt, isHidden: true } };
                });
            } else {
                next = current.filter((token) => token.id !== change.tokenId);
            }
        } else if (change.type === 'discover') {
            const known = new Set(current.map((token) => token.id));
            next = [...current];
            for (const token of change.tokens) {
                if (!known.has(token.id)) {
                    next.push(storeToken(token));
                    known.add(token.id);
                }
            }
            if (next.length === current.length) return;
        } else {
            next = change.tokens.map(storeToken);
            // PLTs are hidden, never deleted. Keep discoveries made while the editor was open.
            if (contract === PLT) {
                const edited = new Set(next.map((token) => token.id));
                next.push(...current.filter((token) => !edited.has(token.id)));
            }
        }
        await chrome.storage.local.set({
            [Tokens]: { ...networks, [genesisHash]: { ...accounts, [address]: { ...collections, [contract]: next } } },
            [metadataKey]: cache,
        });
    });
}
