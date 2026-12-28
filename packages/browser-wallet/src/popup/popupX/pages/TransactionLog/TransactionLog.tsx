import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import InfiniteLoader from 'react-window-infinite-loader';
import { VariableSizeList, VariableSizeList as List } from 'react-window';
import { useTranslation } from 'react-i18next';
import { noOp } from 'wallet-common-helpers';
import AutoSizer from 'react-virtualized-auto-sizer';
import { useAtomValue, useSetAtom } from 'jotai';
import { useUpdateAtom } from 'jotai/utils';

import { getCcdDrop } from '@popup/shared/utils/wallet-proxy';
import { BrowserWalletTransaction } from '@popup/shared/utils/transaction-history-types';
import { addToastAtom } from '@popup/state';
import { useAccountInfo } from '@popup/shared/AccountInfoListenerContext';
import Button from '@popup/popupX/shared/Button';
import { networkConfigurationAtom } from '@popup/store/settings';
import { isMainnet } from '@shared/utils/network-helpers';
import { addPendingTransactionAtom, pendingTransactionsFamily } from '@popup/store/transactions';
import { WalletCredential } from '@shared/storage/types';
import Text from '@popup/popupX/shared/Text';
import Page from '@popup/popupX/shared/Page';
import { useCredential } from '@popup/shared/utils/account-helpers';
import { mainLayoutScrollContext } from '@popup/popupX/page-layouts/MainLayout/MainLayout';
import ExternalLinkIcon from '@assets/svgX/UiKit/Interface/external-link.svg';

import useTransactionPages from './useTransactionPages';
import useTransactionGroups, { TransactionLogParams } from './util';
import TransactionElement, { TRANSACTION_ELEMENT_HEIGHT } from './TransactionElement';
import { TransactionDetailsLocationState } from './TransactionDetails/TransactionDetails';

function AccountActivity({ account }: { account: string }) {
    const SELECT_ACCOUNT_PATH = 'accounts?dcount=1&dentity=account&daddress=';

    const network = useAtomValue(networkConfigurationAtom);

    const accountStatementUrl = useMemo(() => {
        return `${network.ccdScanUrl}${SELECT_ACCOUNT_PATH}${account}`;
    }, [network, account]);

    const handleClick = (url: string) => {
        window.open(url, '_blank');
    };

    return <Button.Icon icon={<ExternalLinkIcon />} onClick={() => handleClick(accountStatementUrl)} />;
}

// Needs to stay in sync with the sizes of the respective elements.
const TITLE_HEIGHT = 32;
const LIST_HEADER_HEIGHT = 36;

interface InfiniteTransactionListProps {
    accountAddress: string;
    transactions: BrowserWalletTransaction[];
    hasNextPage: boolean;
    isNextPageLoading: boolean;
    loadNextPage: () => Promise<void>;
    onTransactionClick(transaction: BrowserWalletTransaction): void;
}

const isHeader = (item: string | BrowserWalletTransaction): item is string => typeof item === 'string';

const isHaveMemo = (item: string | BrowserWalletTransaction) => {
    return typeof item !== 'string' && item?.memo;
};

const getKey = (item: string | BrowserWalletTransaction) =>
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    isHeader(item) ? item : item.transactionHash || item.id!;

/**
 * An infinite scrolling list of transactions. Scrolling towards the bottom of the list
 * triggers loading the next page.
 */
function InfiniteTransactionList({
    accountAddress,
    transactions,
    loadNextPage,
    hasNextPage,
    isNextPageLoading,
    onTransactionClick,
}: InfiniteTransactionListProps) {
    const { t } = useTranslation('x', { keyPrefix: 'transactionLogX' });
    const groups = useTransactionGroups(transactions);
    const headersAndTransactions = [t('title'), ...groups.flat(2)];
    const { setScroll } = useContext(mainLayoutScrollContext);

    const itemCount = hasNextPage ? headersAndTransactions.length + 1 : headersAndTransactions.length;
    const loadMoreItems = isNextPageLoading ? noOp : loadNextPage;
    const isItemLoaded = (index: number) => !hasNextPage || index < headersAndTransactions.length;

    const listRef = React.useRef({});
    const [transactionElements, setTransactionElements] = useState([{ size: 0, open: false }]);
    const getSize = (index: number) => transactionElements[index]?.size || 0;
    const getOpen = (index: number) => transactionElements[index]?.open || false;
    const setTransactionElement = (index: number, size: number, open: boolean) => {
        transactionElements[index] = { size, open };
        setTransactionElements(transactionElements);
    };

    useEffect(() => {
        return () => {
            setScroll(0);
        };
    }, []);

    return (
        <AutoSizer>
            {({ height, width }) => (
                <InfiniteLoader isItemLoaded={isItemLoaded} itemCount={itemCount} loadMoreItems={loadMoreItems}>
                    {({ onItemsRendered, ref }) => (
                        <List
                            className="transaction-log__history"
                            itemCount={headersAndTransactions.length}
                            onItemsRendered={onItemsRendered}
                            ref={(el) => {
                                ref(el);
                                if (el) {
                                    listRef.current = el;
                                }
                            }}
                            width={width}
                            height={height}
                            onScroll={(e) => setScroll(e.scrollOffset)}
                            itemSize={(i) => {
                                if (i === 0) return TITLE_HEIGHT;
                                if (isHeader(headersAndTransactions[i])) return LIST_HEADER_HEIGHT;
                                if (isHaveMemo(headersAndTransactions[i])) return getSize(i);
                                return TRANSACTION_ELEMENT_HEIGHT;
                            }}
                            itemKey={(i) => (i === 0 ? 'title' : getKey(headersAndTransactions[i]))}
                        >
                            {({ index, style }) => {
                                if (!isItemLoaded(index)) {
                                    return <div style={style}>...</div>;
                                }

                                const item = headersAndTransactions[index];
                                if (index === 0 && isHeader(item)) {
                                    return (
                                        <Text.Heading style={style}>
                                            {item}
                                            <AccountActivity account={accountAddress} />
                                        </Text.Heading>
                                    );
                                }
                                if (isHeader(item)) {
                                    return (
                                        <Text.CaptureAdditional className="transaction-log__date" style={style}>
                                            {item}
                                        </Text.CaptureAdditional>
                                    );
                                }
                                return (
                                    <TransactionElement
                                        index={index}
                                        listRef={listRef as { current?: VariableSizeList }}
                                        setTransactionElement={setTransactionElement}
                                        getOpen={getOpen}
                                        accountAddress={accountAddress}
                                        style={style}
                                        key={item.transactionHash ?? item.id}
                                        transaction={item}
                                        onClick={() => onTransactionClick(item)}
                                    />
                                );
                            }}
                        </List>
                    )}
                </InfiniteLoader>
            )}
        </AutoSizer>
    );
}

export interface TransactionListProps {
    account: WalletCredential;
    onTransactionClick(transaction: BrowserWalletTransaction): void;
}

/**
 * Displays a list of transactions from an account's transaction history.
 */
function TransactionList({ onTransactionClick, account }: TransactionListProps) {
    const { t } = useTranslation('x', { keyPrefix: 'transactionLogX' });
    const accountAddress = account.address;
    const pendingTransactions = useAtomValue(pendingTransactionsFamily(accountAddress));
    const addPendingTransaction = useUpdateAtom(addPendingTransactionAtom);
    const network = useAtomValue(networkConfigurationAtom);
    const addToast = useSetAtom(addToastAtom);
    const { transactions, loading, error, hasNextPage, loadNextPage, refresh } = useTransactionPages(
        accountAddress,
        network.genesisHash,
        () => addToast(t('list.error'))
    );
    const allTransactions = useMemo(
        () => [
            ...pendingTransactions.filter(
                (ta) => !transactions.some((tb) => ta.transactionHash === tb.transactionHash)
            ),
            ...transactions,
        ],
        [transactions, pendingTransactions]
    );
    const [amount, setAmount] = useState<bigint>();
    const [disableCcdDropButton, setDisableCcdDropButton] = useState(false);
    const accountInfo = useAccountInfo(account);

    useEffect(() => {
        const balance = accountInfo?.accountAmount.microCcdAmount;
        if (amount !== undefined && balance !== undefined && amount !== balance) refresh();
        setAmount(balance);
    }, [accountInfo?.accountAmount]);

    const retry = error && (
        <Page.Footer>
            <div role="alert">{t('list.error')}</div>
            <Button.Main label={t('list.retry')} onClick={loadNextPage} />
        </Page.Footer>
    );

    function ccdDrop(address: string) {
        getCcdDrop(address).then(addPendingTransaction);
    }

    if (allTransactions.length === 0) {
        if (loading || error) {
            return (
                <Page>
                    <Page.Top heading={t('title')} />
                    <Page.Main>{loading && <span role="status">{t('list.loading')}</span>}</Page.Main>
                    {retry}
                </Page>
            );
        }

        // If a test network then display button.
        return (
            <Page>
                <Page.Top heading={t('title')} />
                <Page.Main>{t('list.noTransactions')}</Page.Main>
                {!isMainnet(network) && (
                    <Page.Footer>
                        <Button.Main
                            label={t('list.requestCcd')}
                            disabled={disableCcdDropButton}
                            onClick={() => {
                                setDisableCcdDropButton(true);
                                ccdDrop(accountAddress);
                            }}
                        />
                    </Page.Footer>
                )}
            </Page>
        );
    }

    const txKey = transactions[0]?.transactionHash || transactions[0]?.id || '';
    const listKey = `${accountAddress}${txKey}`;

    return (
        <Page className="transaction-log">
            <Page.Main className="flex-child-fill">
                <InfiniteTransactionList
                    key={listKey}
                    accountAddress={accountAddress}
                    transactions={allTransactions}
                    loadNextPage={loadNextPage}
                    hasNextPage={hasNextPage}
                    isNextPageLoading={loading}
                    onTransactionClick={onTransactionClick}
                />
            </Page.Main>
            {retry}
        </Page>
    );
}

export default function Loader() {
    const params = useParams<TransactionLogParams>();
    const account = useCredential(params.account);
    const { genesisHash } = useAtomValue(networkConfigurationAtom);
    const nav = useNavigate();

    if (account === undefined) {
        // No account address in the path.
        return <Navigate to="../" />;
    }

    const navToTransactionDetails = (transaction: BrowserWalletTransaction) => {
        const state: TransactionDetailsLocationState = {
            transaction,
        };
        nav(transaction.transactionHash ?? '__special__', { state });
    };

    return (
        <TransactionList
            key={`${genesisHash}:${account.address}`}
            account={account}
            onTransactionClick={navToTransactionDetails}
        />
    );
}
