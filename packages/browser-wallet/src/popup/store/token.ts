/* eslint-disable @typescript-eslint/no-unused-vars */
import { Atom, atom, WritableAtom } from 'jotai';
import { mapRecordValues } from 'wallet-common-helpers';
import { atomFamily } from 'jotai/utils';
import { ChromeStorageKey, TokenIdAndMetadata, TokenMetadata, TokenStorage } from '@shared/storage/types';
import { ContractBalances, getContractBalances, mapPltToLoadedToken } from '@shared/utils/token-helpers';
import { addToastAtom } from '@popup/state';
import { AccountInfo, ContractAddress } from '@concordium/web-sdk';
import { getContractName } from '@shared/utils/contract-helpers';
import { PLT } from '@shared/constants/token';
import { getPltToken } from '@popup/shared/utils/wallet-proxy';
import { accountInfoFamily } from '@popup/shared/AccountInfoListenerContext/AccountInfoListenerContext';
import { AsyncWrapper, atomWithChromeStorage } from './utils';
import { readToken, saveTokens } from './tokenStorage';
import { grpcClientAtom, networkConfigurationAtom } from './settings';
import { selectedAccountAtom } from './account';

export const storedTokensAtom = atomWithChromeStorage<Record<string, Record<string, TokenStorage[]>>>(
    ChromeStorageKey.Tokens,
    {},
    true
);
export const tokenMetadataAtom = atomWithChromeStorage<Record<string, TokenMetadata>>(
    ChromeStorageKey.TokenMetadata,
    {},
    true
);

export type AccountTokens = Record<string, TokenIdAndMetadata[]>;
export type Tokens = Record<string, AccountTokens>;
export const tokensAtom = atom<AsyncWrapper<Tokens>>((get) => {
    const tokens = get(storedTokensAtom);
    const tokenMetadata = get(tokenMetadataAtom);

    if (tokens.loading || tokenMetadata.loading) {
        return { loading: true, value: {} as Tokens };
    }
    return {
        loading: false,
        value: mapRecordValues(tokens.value, (accountTokens) =>
            mapRecordValues(accountTokens, (collectionTokens) =>
                collectionTokens.map((token) => readToken(token, tokenMetadata.value))
            )
        ),
    };
});

export const accountTokensFamily = atomFamily<
    string,
    WritableAtom<AsyncWrapper<AccountTokens>, { contractIndex: string; newTokens: TokenIdAndMetadata[] }, Promise<void>>
>((accountAddress) =>
    atom(
        (get) => {
            const tokens = get(tokensAtom);
            if (tokens.loading) {
                return { loading: true, value: {} };
            }
            return { loading: false, value: tokens.value[accountAddress] || {} };
        },
        async (get, _set, { contractIndex, newTokens }) => {
            if (get(tokensAtom).loading) throw new Error('Unable to update tokens while they are loading');
            const { genesisHash } = get(networkConfigurationAtom);
            await saveTokens(genesisHash, accountAddress, contractIndex, { type: 'replace', tokens: newTokens });
        }
    )
);

export const currentAccountTokensAtom = atom<
    AsyncWrapper<AccountTokens>,
    { contractIndex: string; newTokens: TokenIdAndMetadata[] },
    Promise<void>
>(
    (get) => {
        const currentAccount = get(selectedAccountAtom);
        if (!currentAccount) {
            return { loading: true, value: {} };
        }
        return get(accountTokensFamily(currentAccount));
    },
    async (get, set, update) => {
        const currentAccount = get(selectedAccountAtom);
        if (!currentAccount) {
            throw new Error('Unable to update tokens for an account if there is no chosen account');
        }
        return set(accountTokensFamily(currentAccount), update);
    }
);

export const hidePltInRemove = (tokens: TokenIdAndMetadata[], tokenId: string) =>
    tokens?.reduce((acc, t) => {
        if (t.id === tokenId) {
            return [...acc, { ...t, metadata: { ...t.metadata, isHidden: true } }];
        }
        return [...acc, t];
    }, [] as TokenIdAndMetadata[]);

export const removeTokenFromCurrentAccountAtom = atom<null, { contractIndex: string; tokenId: string }, Promise<void>>(
    null,
    async (get, _set, { contractIndex, tokenId }) => {
        const address = get(selectedAccountAtom);
        const { genesisHash } = get(networkConfigurationAtom);
        if (!address || get(tokensAtom).loading) throw new Error('Unable to update tokens');
        await saveTokens(genesisHash, address, contractIndex, { type: 'remove', tokenId });
    }
);

const BALANCES_UPDATE_INTERVAL = 1000 * 60; // 1 minute

const cbf = atomFamily<string, Atom<ContractBalances>>((identifier: string) => {
    const parts = identifier.split('.');

    if ((parts as (string | undefined)[]).includes(undefined)) {
        throw new Error('Could not get token balance family due to invalid input');
    }

    const [accountAddress, contractIndex] = parts;

    const baseAtom = atom<ContractBalances>({});

    const derivedAtom = atom<ContractBalances, void, Promise<void>>(
        (get) => get(baseAtom),
        async (get, set) => {
            const client = get(grpcClientAtom);
            const tokens = get(accountTokensFamily(accountAddress));
            const tokenIds = tokens.value[contractIndex]?.map((t) => t.id) ?? [];

            if (tokenIds.length === 0) return;

            if (contractIndex !== PLT) {
                const instanceInfo = await client.getInstanceInfo(ContractAddress.create(BigInt(contractIndex)));

                let balances = {};
                if (instanceInfo !== undefined) {
                    balances = await getContractBalances(
                        client,
                        {
                            index: BigInt(contractIndex),
                            subindex: 0n,
                            contractName: getContractName(instanceInfo),
                        },
                        tokenIds,
                        accountAddress,
                        (error) => set(addToastAtom, error)
                    );
                }
                set(baseAtom, balances);
            } else {
                const accountInfo = get(accountInfoFamily(accountAddress));
                const balances = accountInfo?.accountTokens.reduce(
                    (acc, t) => ({ ...acc, [t.id.toString()]: t.state.balance.value }),
                    {}
                );
                if (balances) {
                    set(baseAtom, balances);
                }
            }
        }
    );

    derivedAtom.onMount = (setValue) => {
        setValue();
        const i = setInterval(setValue, BALANCES_UPDATE_INTERVAL);

        return () => clearInterval(i);
    };

    return derivedAtom;
});

export const contractBalancesFamily = (accountAddress: string, contractIndex: string) =>
    cbf(`${accountAddress}.${contractIndex}`);

export const autoAddPltToAccount = (accountInfo: AccountInfo | undefined) => {
    const tokenListWriteAtom = atom(null, async (get, _set, signal: AbortSignal) => {
        if (!accountInfo) return;
        const { address } = accountInfo.accountAddress;
        const { genesisHash } = get(networkConfigurationAtom);
        const tokens = get(accountTokensFamily(address));
        if (tokens.loading) return;

        const known = new Set(tokens.value[PLT]?.map((token) => token.id));
        const additions: TokenIdAndMetadata[] = [];
        const missing = accountInfo.accountTokens.map(({ id }) => id.toString()).filter((id) => !known.has(id));
        for (const tokenId of missing) {
            // A temporary lookup failure can be retried on the next refresh.
            const data = await getPltToken(tokenId).catch(() => undefined);
            if (signal.aborted) return;
            if (data) {
                const { id, metadata, metadataLink } = await mapPltToLoadedToken(data, accountInfo, tokens);
                if (signal.aborted) return;
                additions.push({ id, metadata, metadataLink });
            }
        }

        if (additions.length) {
            await saveTokens(genesisHash, address, PLT, { type: 'discover', tokens: additions });
        }
    });

    tokenListWriteAtom.onMount = (setValue) => {
        const controller = new AbortController();
        const refresh = () => setValue(controller.signal);
        refresh();
        const interval = setInterval(refresh, BALANCES_UPDATE_INTERVAL);
        return () => {
            controller.abort();
            clearInterval(interval);
        };
    };

    return tokenListWriteAtom;
};
