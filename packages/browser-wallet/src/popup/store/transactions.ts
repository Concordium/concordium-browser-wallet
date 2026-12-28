import { BrowserWalletAccountTransaction, TransactionStatus } from '@popup/shared/utils/transaction-history-types';
import { atom, WritableAtom } from 'jotai';
import { atomFamily } from 'jotai/utils';
import { stringify, parse } from 'wallet-common-helpers';
import { ChromeStorageKey } from '@shared/storage/types';
import { ACCOUNT_INFO_RETRIEVAL_INTERVAL_MS } from '@popup/shared/account-info-listener';
import { sessionPendingTransactions } from '@shared/storage/access';
import { accountInfoFamily } from '@popup/shared/AccountInfoListenerContext/AccountInfoListenerContext';
import { monitorTransaction } from './monitorTransaction';
import { accountsAtom, selectedAccountAtom } from './account';
import { atomWithChromeStorage } from './utils';
import { networkConfigurationAtom } from './settings';

const TRANSACTION_CHECK_INTERVAL = ACCOUNT_INFO_RETRIEVAL_INTERVAL_MS;
const TRANSACTION_MONITOR_START_DELAY = 3000;

// All networks share one session key. Serialize additions and completions across wallet windows
// and always merge with the latest list, including when two pending hashes finish together.
async function updatePending(
    genesisHash: string,
    change: (current: BrowserWalletAccountTransaction[]) => BrowserWalletAccountTransaction[]
) {
    return navigator.locks.request('concordium_pending_transactions', async () => {
        const stored = await sessionPendingTransactions.get(genesisHash);
        const current: BrowserWalletAccountTransaction[] = (stored ?? []).map(parse);
        const next = change(current);
        await sessionPendingTransactions.set(genesisHash, next.map(stringify));
        return next;
    });
}

const pendingTransactionsAtom = (() => {
    const baseAtom = atomWithChromeStorage<string[]>(ChromeStorageKey.PendingTransactions, []);
    const derived = atom<BrowserWalletAccountTransaction[], BrowserWalletAccountTransaction[], Promise<void>>(
        (get) => get(baseAtom).map(parse),
        async (get, set, transactions) => {
            const network = get(networkConfigurationAtom);
            const pending: BrowserWalletAccountTransaction[] =
                transactions.length > 0
                    ? await updatePending(network.genesisHash, (current) => [...current, ...transactions])
                    : (
                          (await sessionPendingTransactions.get(network.genesisHash)) ?? []
                      ).map<BrowserWalletAccountTransaction>(parse);

            const check = async ({ transactionHash, toAddress, fromAddress }: BrowserWalletAccountTransaction) => {
                const result = await monitorTransaction(network, transactionHash, TRANSACTION_CHECK_INTERVAL);
                if (!result) return;
                await updatePending(network.genesisHash, (current) =>
                    current.map((tx) => (tx.transactionHash === transactionHash ? { ...tx, ...result } : tx))
                );
                if (network.genesisHash !== get(networkConfigurationAtom).genesisHash) return;
                const accounts = get(accountsAtom);
                const refresh = (address?: string) => {
                    if (address && accounts.includes(address)) set(accountInfoFamily(address));
                };
                refresh(fromAddress);
                if (result.status === TransactionStatus.Finalized) refresh(toAddress);
            };

            pending
                .filter((tx) => tx.status === TransactionStatus.Pending)
                .forEach((tx) => {
                    // An unavailable session store must not turn an accepted submission into a rejection.
                    check(tx).catch(() => undefined);
                });
        }
    );

    derived.onMount = (startMonitoring) => {
        const resume = () => startMonitoring([]).catch(() => undefined);
        const initial = setTimeout(resume, TRANSACTION_MONITOR_START_DELAY);
        // Revisit pending entries after prolonged outages, without duplicating active requests.
        const retry = setInterval(resume, 4 * TRANSACTION_CHECK_INTERVAL);
        return () => {
            clearTimeout(initial);
            clearInterval(retry);
        };
    };

    return derived;
})();

const isForAccount = (address: string) => (transaction: BrowserWalletAccountTransaction) =>
    [transaction.fromAddress, transaction.toAddress].includes(address);

const pendingTransactionsFamily = atomFamily<
    string,
    WritableAtom<BrowserWalletAccountTransaction[], BrowserWalletAccountTransaction[], Promise<void>>
>((address) =>
    atom(
        (get) => get(pendingTransactionsAtom).filter(isForAccount(address)),
        (_, set, transactions) => set(pendingTransactionsAtom, transactions)
    )
);

export const selectedPendingTransactionsAtom = atom<BrowserWalletAccountTransaction[]>((get) => {
    const selectedAccount = get(selectedAccountAtom);
    if (selectedAccount === undefined) {
        return [];
    }

    return get(pendingTransactionsFamily(selectedAccount));
});

export const addPendingTransactionAtom = atom<null, BrowserWalletAccountTransaction, Promise<void>>(
    null,
    (_, set, transaction) => set(pendingTransactionsAtom, [transaction])
);
