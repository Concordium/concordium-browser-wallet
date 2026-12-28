import { atom, useAtomValue } from 'jotai';
import type { AccountInfo } from '@concordium/web-sdk';
import { contractBalancesFamily } from '@popup/store/token';
import type { ContractBalances } from '@shared/utils/token-helpers';
import type { TokenPickerVariant } from './View';

const noContract = atom<ContractBalances>({});

export type CcdBalanceType = 'total' | 'available';

/** CCD and PLT balances arrive with each account refresh. Only CIS-2 needs a contract subscription. */
export default function useTransferBalance(
    account: AccountInfo,
    mode: CcdBalanceType,
    token: TokenPickerVariant | undefined
) {
    const contract = token?.tokenType === 'cis2' ? token.tokenAddress : undefined;
    const balances = useAtomValue(
        contract
            ? contractBalancesFamily(account.accountAddress.address, contract.contract.index.toString())
            : noContract
    );
    if (contract) return balances[contract.id];
    if (token?.tokenType === 'plt') {
        return account.accountTokens.find(({ id }) => id.toString() === token.tokenSymbol)?.state.balance.value ?? 0n;
    }
    return (mode === 'available' ? account.accountAvailableBalance : account.accountAmount).microCcdAmount;
}

export function maximumAmount(balance: bigint | undefined, fee: bigint, availableCcd: bigint, isCcd: boolean) {
    if (balance === undefined || availableCcd < fee) return undefined;
    const maximum = isCcd ? balance - fee : balance;
    return maximum > 0n ? maximum : undefined;
}
