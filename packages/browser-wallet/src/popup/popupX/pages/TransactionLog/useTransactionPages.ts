import { useEffect, useRef, useState } from 'react';
import { partition } from 'wallet-common-helpers';
import { BrowserWalletTransaction } from '@popup/shared/utils/transaction-history-types';
import { getTransactions } from '@popup/shared/utils/wallet-proxy';
import { decodeMemo } from '@popup/popupX/shared/utils/helpers';

const TRANSACTIONS_LIMIT = 20;

/**
 * Update an existing list of descending transactions with a new list of ascending transactions,
 * ensuring that any overlaps are updated with the values from the new list of transactions.
 */
function updateTransactionsWithNewTransactions(
    existingTransactions: BrowserWalletTransaction[],
    newTransactions: BrowserWalletTransaction[]
) {
    const existingHashes = existingTransactions
        .filter((trx) => trx.transactionHash !== undefined)
        .map((trs) => trs.transactionHash);
    const transactionUpdates: Record<string, BrowserWalletTransaction> = {} as Record<string, BrowserWalletTransaction>;

    const [existing, allNew] = partition(newTransactions, (transaction) =>
        existingHashes.includes(transaction.transactionHash)
    );
    existing.forEach((element) => {
        transactionUpdates[element.transactionHash] = element;
    });

    // Update the existing transactions and save in a new array.
    const updatedExistingTransactions = [...existingTransactions].map((existingTransaction) => {
        if (transactionUpdates[existingTransaction.transactionHash]) {
            return transactionUpdates[existingTransaction.transactionHash];
        }
        return existingTransaction;
    });

    return [...allNew.reverse(), ...updatedExistingTransactions];
}

function withDecodedMemo(transaction: BrowserWalletTransaction) {
    return transaction.memo ? { ...transaction, memo: decodeMemo(transaction.memo) } : transaction;
}

export default function useTransactionPages(address: string, genesisHash: string, onRefreshError: () => void) {
    const [transactions, setTransactions] = useState<BrowserWalletTransaction[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [more, setMore] = useState(false);
    const page = useRef<AbortController>();
    const updates = useRef<AbortController>();

    // InfiniteLoader can ask twice before React renders the loading state. Retry uses the same cursor.
    async function load(from?: number) {
        if (page.current) return;
        const controller = new AbortController();
        page.current = controller;
        const { signal } = controller;
        setLoading(true);
        setError(false);
        try {
            const result = await getTransactions(address, TRANSACTIONS_LIMIT, 'descending', { from, signal });
            if (signal.aborted) return;
            const rows = result.transactions.map(withDecodedMemo);
            setTransactions((previous) => (from === undefined ? rows : previous.concat(rows)));
            setMore(result.full);
        } catch {
            if (!signal.aborted) setError(true);
        } finally {
            if (!signal.aborted) {
                page.current = undefined;
                setLoading(false);
            }
        }
    }

    useEffect(() => {
        setTransactions([]);
        setMore(false);
        load();
        return () => {
            page.current?.abort();
            page.current = undefined;
            updates.current?.abort();
        };
    }, [address, genesisHash]);

    async function refresh() {
        if (!transactions.length) {
            if (!loading && !error) await load();
            return;
        }
        updates.current?.abort();
        const controller = new AbortController();
        updates.current = controller;
        const { signal } = controller;
        let from = transactions[0].id;
        const fresh: BrowserWalletTransaction[] = [];
        try {
            while (!signal.aborted) {
                const result = await getTransactions(address, TRANSACTIONS_LIMIT, 'ascending', { from, signal });
                if (signal.aborted) return;
                fresh.push(...result.transactions.map(withDecodedMemo));
                if (!result.full || !result.transactions.length) break;
                from = fresh[fresh.length - 1].id;
            }
            // A descending page may have arrived while the new transactions were in flight.
            setTransactions((previous) => updateTransactionsWithNewTransactions(previous, fresh));
        } catch {
            if (!signal.aborted) onRefreshError();
        }
    }

    return {
        transactions,
        loading,
        error,
        hasNextPage: more && !error,
        loadNextPage: () => load(transactions[transactions.length - 1]?.id),
        refresh,
    };
}
