import { getTransactionStatus } from '@popup/shared/utils/wallet-proxy';
import { finalSubmissionStatus } from '@popup/shared/utils/submissionStatus';
import { monitorTransaction } from '@popup/store/monitorTransaction';

jest.mock('@popup/shared/utils/wallet-proxy', () => ({ getTransactionStatus: jest.fn() }));
jest.mock('wallet-common-helpers', () => ({ sleep: async () => undefined }));
jest.mock('@popup/shared/utils/transaction-history-types', () => ({
    TransactionStatus: { Finalized: 'finalized', Failed: 'failed' },
}));

const lookup = getTransactionStatus as jest.Mock;
const network = { genesisHash: 'N', explorerUrl: 'https://one.invalid' };
const confirmed = { status: 'finalized', cost: '1' };

beforeEach(() => {
    lookup.mockReset();
});

it.each([
    { status: 'committed', outcome: 'success', cost: 3 },
    { status: 'committed', outcome: 'reject', cost: 3 },
    { status: 'committed', outcome: 'ambiguous', cost: 3 },
    { status: 'received' },
    { status: 'absent' },
    { status: 'finalized', outcome: 'ambiguous', cost: 3 },
    { status: 'finalized', outcome: 'success', cost: 'invalid' },
    { status: 'finalized', outcome: 'success', cost: -1 },
    { status: 'finalized', outcome: 'reject' },
])('does not settle prematurely on $status/$outcome/$cost', (reply) => {
    expect(finalSubmissionStatus(reply)).toBeUndefined();
});

it('distinguishes final success and final rejection and retains zero cost', () => {
    expect(finalSubmissionStatus({ status: 'finalized', outcome: 'success', cost: 1 })).toEqual(confirmed);
    expect(finalSubmissionStatus({ status: 'finalized', outcome: 'reject', cost: '0' })).toEqual({
        status: 'failed',
        cost: '0',
    });
});

it('retries network and pending responses on the original network', async () => {
    lookup
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(confirmed);
    await expect(monitorTransaction(network, 'T', 1)).resolves.toEqual({ status: 'finalized', cost: 1n });
    expect(lookup.mock.calls).toEqual(Array(3).fill(['T', network.explorerUrl]));
});

it('releases the hash after an outage so a later poll can recover', async () => {
    lookup.mockRejectedValue(new Error('offline'));
    await expect(monitorTransaction(network, 'T', 1)).resolves.toBeUndefined();
    expect(lookup).toHaveBeenCalledTimes(4);
    lookup.mockResolvedValueOnce({ status: 'failed', cost: '2' });
    await expect(monitorTransaction(network, 'T', 1)).resolves.toEqual({ status: 'failed', cost: 2n });
});

it('only deduplicates a hash within the same network', async () => {
    const finish = jest.fn<void, []>();
    lookup
        .mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish.mockImplementation(() => resolve(confirmed));
                })
        )
        .mockResolvedValue(confirmed);
    const first = monitorTransaction(network, 'T', 1);
    await expect(monitorTransaction(network, 'T', 1)).resolves.toBeUndefined();
    await expect(monitorTransaction({ genesisHash: 'M', explorerUrl: 'https://two.invalid' }, 'T', 1)).resolves.toEqual(
        { status: 'finalized', cost: 1n }
    );
    finish();
    await first;
    expect(lookup).toHaveBeenCalledTimes(2);
});
