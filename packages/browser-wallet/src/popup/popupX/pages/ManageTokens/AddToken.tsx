import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Page from '@popup/popupX/shared/Page';
import Text from '@popup/popupX/shared/Text';
import FormSearch from '@popup/popupX/shared/Form/Search';
import { useForm } from '@popup/popupX/shared/Form';
import { useAtom, useAtomValue } from 'jotai';
import { grpcClientAtom } from '@popup/store/settings';
import {
    ChoiceStatus,
    confirmCIS2Contract,
    ContractDetails,
    ContractTokenDetails,
    mapPltToLoadedToken,
} from '@shared/utils/token-helpers';
import { fetchTokensConfigure } from '@popup/pages/Account/Tokens/ManageTokens/utils';
import { selectedAccountAtom } from '@popup/store/account';
import { ContractAddress } from '@concordium/web-sdk';
import { logWarningMessage } from '@shared/utils/log-helpers';
import Form from '@popup/popupX/shared/Form/Form';
import TokenList from '@popup/popupX/shared/TokenList';
import { LoaderInline } from '@popup/popupX/shared/Loader';
import Button from '@popup/popupX/shared/Button';
import { absoluteRoutes } from '@popup/popupX/constants/routes';
import { currentAccountTokensAtom, hidePltInRemove } from '@popup/store/token';
import { PLT } from '@shared/constants/token';
import { TokenIdAndMetadata } from '@shared/storage/types';
import { useGenericToast } from '@popup/popupX/shared/utils/hooks';
import { SearchTokenDetails } from '@popup/popupX/pages/ManageTokens';
import { getPltToken } from '@popup/shared/utils/wallet-proxy';
import { useSelectedAccountInfo } from '@popup/shared/AccountInfoListenerContext/AccountInfoListenerContext';
import useTokenSearch from './useTokenSearch';

type LoadedTokens = ContractTokenDetails & { status: ChoiceStatus };

type TokenRowProps = {
    token: LoadedTokens;
    id: string;
    contractAddress: ContractAddress.Serializable;
    updateTokenStatus(checked: boolean, id: string): void;
};

function TokenRow({ token, id, contractAddress, updateTokenStatus }: TokenRowProps) {
    const [detailsIsOpen, setDetailsIsOpen] = useState(false);
    const { status } = token;

    return (
        <>
            <SearchTokenDetails
                token={token}
                contractAddress={contractAddress}
                detailsIsOpen={detailsIsOpen}
                setDetailsIsOpen={setDetailsIsOpen}
            />
            <TokenList.Item
                thumbnail={token.metadata?.display?.url}
                symbol={token.metadata?.symbol?.toString()}
                error={token.error}
                checked={status === ChoiceStatus.chosen || status === ChoiceStatus.existing}
                onClick={() => {
                    setDetailsIsOpen(true);
                }}
                onChange={(e) => {
                    updateTokenStatus(e.target.checked, id);
                }}
            />
        </>
    );
}

type FormValues = {
    nameOrIndex: string;
    tokenId: string;
};

// ToDo need full rework PLT not compatible with CIS2 in app, metadataLink important
function AddToken({ account }: { account: string }) {
    const { t } = useTranslation('x', { keyPrefix: 'mangeTokens' });
    const nav = useNavigate();
    const toast = useGenericToast();
    const form = useForm<FormValues>({
        defaultValues: { nameOrIndex: '', tokenId: '' },
    });
    const nameOrIndexValue = (form.watch('nameOrIndex') ?? '').trim();
    const tokenIdValue = (form.watch('tokenId') ?? '').toLowerCase();
    const client = useAtomValue(grpcClientAtom);
    const [accountTokens, setAccountTokens] = useAtom(currentAccountTokensAtom);
    const selectedAccount = useSelectedAccountInfo();
    const numeric = Number(nameOrIndexValue) >= 0;
    const ready = !accountTokens.loading && (numeric || selectedAccount?.accountAddress.address === account);
    const { page, scope, next } = useTokenSearch(account, client, ready ? nameOrIndexValue : '', async (cursor) => {
        if (!numeric) {
            const plt = await getPltToken(nameOrIndexValue);
            if (!plt || !selectedAccount) return t('noTokensError');
            const mapped = await mapPltToLoadedToken(plt, selectedAccount, accountTokens);
            return { tokens: [{ ...mapped, pageId: 1 }], hasMore: false };
        }
        if (!/^\d+$/.test(nameOrIndexValue)) return t('invalidIndex');
        const index = BigInt(nameOrIndexValue);
        if (index >= 2n ** 64n) return t('indexMax');
        let instance;
        try {
            instance = await client.getInstanceInfo(ContractAddress.create(index));
        } catch {
            return t('noContractFound');
        }
        if (!instance) return t('noContractFound');
        const details: ContractDetails = { contractName: instance.name.value.substring(5), index, subindex: 0n };
        const error = await confirmCIS2Contract(client, details);
        if (error !== undefined) return error;
        const errors: string[] = [];
        const response = await fetchTokensConfigure(details, client, account, (errorMessage) =>
            errors.push(errorMessage)
        )(cursor);
        if (errors.length) logWarningMessage(errors.join('\n'));
        if (cursor === undefined && !response.tokens.length) return t('noTokensError');
        return response;
    });
    const tokenContractKey = numeric && /^\d+$/.test(nameOrIndexValue) ? BigInt(nameOrIndexValue).toString() : PLT;
    const [edits, setEdits] = useState<{ scope: typeof scope; choices: Map<string, boolean> }>();
    const choices = edits?.scope === scope ? edits.choices : undefined;
    const loadedTokens: LoadedTokens[] = (page?.tokens ?? []).map((token) => {
        const existing = accountTokens.value[tokenContractKey]?.find(({ id }) => id === token.id);
        const chosen = choices?.get(token.id);
        let status = existing && !existing.metadata.isHidden ? ChoiceStatus.existing : ChoiceStatus.discarded;
        if (chosen !== undefined) status = chosen ? ChoiceStatus.chosen : ChoiceStatus.discarded;
        return { ...token, metadata: token.metadata ?? {}, status };
    });
    const filteredTokens = loadedTokens.filter(
        ({ id, metadata }) =>
            loadedTokens.length <= 4 ||
            id.toLowerCase().includes(tokenIdValue) ||
            metadata.name?.toLowerCase().includes(tokenIdValue)
    );
    const updateTokenStatus = (checked: boolean, id: string) => {
        setEdits((previous) => ({
            scope,
            choices: new Map(previous?.scope === scope ? previous.choices : undefined).set(id, checked),
        }));
    };

    const updateAddDate = (token: LoadedTokens) =>
        ({
            ...token,
            metadata: { ...token.metadata, addedAt: Date.now() },
        } as TokenIdAndMetadata);

    const setTokens = () => {
        if (!page || page.loading || !loadedTokens.length || form.getValues('nameOrIndex').trim() !== scope.query)
            return;
        const initialTokens = accountTokens.value[tokenContractKey] || [];

        const newTokens = loadedTokens
            .reduce((acc, token) => {
                if (token.status === ChoiceStatus.discarded) {
                    if (tokenContractKey === PLT) {
                        return hidePltInRemove(acc, token.id);
                    }
                    return acc.filter(({ id }) => id !== token.id);
                }

                if (token.status === ChoiceStatus.chosen && !acc.find(({ id }) => id === token.id)) {
                    return [...acc, updateAddDate(token)];
                }

                if (token.status === ChoiceStatus.chosen && acc.find(({ id }) => id === token.id)?.metadata?.isHidden) {
                    return [...acc.filter(({ id }) => id !== token.id), updateAddDate(token)];
                }

                return acc;
            }, initialTokens)
            .map(({ id, metadata, metadataLink }) => ({ id, metadata, metadataLink }));

        setAccountTokens({ contractIndex: tokenContractKey, newTokens });
        toast('Token list updated');
        nav(absoluteRoutes.home.manageTokenList.path);
    };

    const haveTokens = loadedTokens.length;
    return (
        <Page className="add-token-x">
            <Page.Top heading={t('addToken')} />
            <Page.Main>
                <Text.MainRegular>{t('enterContract')}</Text.MainRegular>
                <Form
                    formMethods={form}
                    onSubmit={() => {
                        if (page?.error !== undefined) next();
                    }}
                >
                    {(f) => (
                        <>
                            <FormSearch
                                autoFocus
                                control={f.control}
                                label={t('nameOrIndex')}
                                name="nameOrIndex"
                                rules={{
                                    required: t('indexRequired'),
                                }}
                            />
                            {haveTokens > 4 && <FormSearch control={f.control} label={t('tokenName')} name="tokenId" />}
                        </>
                    )}
                </Form>
                <TokenList>
                    {filteredTokens.map((token) => (
                        <TokenRow
                            key={JSON.stringify([nameOrIndexValue, token.id])}
                            token={token}
                            id={token.id}
                            contractAddress={{ index: nameOrIndexValue, subindex: '0' }}
                            updateTokenStatus={updateTokenStatus}
                        />
                    ))}
                    {nameOrIndexValue && (!page || page.loading) && <LoaderInline />}
                    {page?.error !== undefined && (
                        <>
                            <p role="alert">{page.error || t('lookupError')}</p>
                            <Button.Main variant="secondary" label={t('retry')} onClick={next} />
                        </>
                    )}
                    {page?.hasMore && page.error === undefined && (
                        <Button.Main variant="secondary" label={t('loadMore')} disabled={page.loading} onClick={next} />
                    )}
                </TokenList>
            </Page.Main>
            <Page.Footer>
                {!!loadedTokens.length && (
                    <Button.Main disabled={!page || page.loading} label={t('addSelected')} onClick={setTokens} />
                )}
            </Page.Footer>
        </Page>
    );
}

export default function AddTokenRoot() {
    const account = useAtomValue(selectedAccountAtom);
    if (!account) return null;

    return <AddToken account={account} />;
}
