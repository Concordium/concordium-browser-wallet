import { TransactionStatus } from './transaction-history-types';

type Submission = { status?: unknown; outcome?: unknown; cost?: unknown };

/** A committed submission may still change outcome before finalization. */
export function finalSubmissionStatus({ status, outcome, cost }: Submission) {
    if (status !== 'finalized' || (outcome !== 'success' && outcome !== 'reject')) return undefined;
    if (
        typeof cost === 'number'
            ? !Number.isSafeInteger(cost) || cost < 0
            : typeof cost !== 'string' || !/^\d+$/.test(cost)
    ) {
        return undefined;
    }
    return {
        status: outcome === 'success' ? TransactionStatus.Finalized : TransactionStatus.Failed,
        cost: String(cost),
    };
}
