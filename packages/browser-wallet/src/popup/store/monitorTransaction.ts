import { sleep } from 'wallet-common-helpers';
import type { NetworkConfiguration } from '@shared/storage/types';
import { getTransactionStatus } from '@popup/shared/utils/wallet-proxy';

const active = new Set<string>();
// A mounted wallet revisits the pending list every four intervals. Bound each batch even
// when the node has no record of a transaction or the user leaves the view.
const MAX_LOOKUPS = 4;

export async function monitorTransaction(
    network: Pick<NetworkConfiguration, 'genesisHash' | 'explorerUrl'>,
    hash: string,
    interval: number
) {
    const key = JSON.stringify([network.genesisHash, hash]);
    if (active.has(key)) return undefined;
    active.add(key);
    try {
        for (let lookup = 0; lookup < MAX_LOOKUPS; lookup += 1) {
            try {
                // Each lookup must finish before scheduling another for the same hash.
                // eslint-disable-next-line no-await-in-loop
                const result = await getTransactionStatus(hash, network.explorerUrl);
                if (result) return { status: result.status, cost: BigInt(result.cost) };
            } catch {
                // The transaction is still pending locally. Never resubmit it from the monitor.
            }
            if (lookup + 1 < MAX_LOOKUPS) {
                // eslint-disable-next-line no-await-in-loop
                await sleep(interval);
            }
        }
        return undefined;
    } finally {
        // A lookup error must not prevent a later monitor from claiming this transaction.
        active.delete(key);
    }
}
