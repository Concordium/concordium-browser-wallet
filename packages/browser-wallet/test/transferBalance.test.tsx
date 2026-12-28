import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import type { AccountInfo } from '@concordium/web-sdk';
import type { TokenPickerVariant } from '@popup/popupX/shared/Form/TokenAmount/View';
import useTransferBalance, {
    CcdBalanceType,
    maximumAmount,
} from '@popup/popupX/shared/Form/TokenAmount/useTransferBalance';
import { contractBalancesFamily } from '@popup/store/token';

jest.mock('@popup/store/token', () => {
    const balances = jest.requireActual('jotai').atom({ X: 40n });
    return { contractBalancesFamily: jest.fn(() => balances) };
});
const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');
let root: Root;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    root = createRoot(document.createElement('div'));
    jest.clearAllMocks();
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
let balance: bigint | undefined;
function Amount({ account, mode, token }: { account: AccountInfo; mode: CcdBalanceType; token?: TokenPickerVariant }) {
    balance = useTransferBalance(account, mode, token);
    return null;
}

function show(value: bigint, mode: CcdBalanceType = 'available', token?: TokenPickerVariant) {
    const account = {
        accountAddress: { address: 'A' },
        accountAmount: { microCcdAmount: value + 10n },
        accountAvailableBalance: { microCcdAmount: value },
        accountTokens: [{ id: 'X', state: { balance: { value } } }],
    } as unknown as AccountInfo;
    act(() => root.render(<Amount account={account} mode={mode} token={token} />));
}

it('updates available CCD and Send Max for the same account without remounting', () => {
    show(3000000000n);
    expect(maximumAmount(balance, 100000n, 3000000000n, true)).toBe(2999900000n);
    show(40000000n);
    expect(balance).toBe(40000000n);
    expect(maximumAmount(balance, 100000n, 40000000n, true)).toBe(39900000n);
    expect(maximumAmount(balance, 200000n, 40000000n, true)).toBe(39800000n);
    show(40000000n, 'total');
    expect(balance).toBe(40000010n);
});

it('reads the current PLT amount and never deducts a CCD fee from a token', () => {
    const token = { tokenType: 'plt' as const, tokenSymbol: 'X' };
    show(100n, 'available', token);
    expect(balance).toBe(100n);
    show(30n, 'available', token);
    expect(maximumAmount(balance, 10n, 10n, false)).toBe(30n);
    show(30n, 'available', { ...token, tokenSymbol: 'Y' });
    expect(balance).toBe(0n);
});

it('subscribes to the sender contract for CIS-2 tokens', () => {
    show(10n, 'available', {
        tokenType: 'cis2',
        tokenAddress: { id: 'X', contract: { index: 42n, subindex: 0n } },
    } as TokenPickerVariant);
    expect(contractBalancesFamily).toHaveBeenCalledWith('A', '42');
    expect(balance).toBe(40n);
});

it('does not offer Max when the balance is missing or the fee cannot be covered', () => {
    expect(maximumAmount(undefined, 1n, 100n, false)).toBeUndefined();
    expect(maximumAmount(100n, 20n, 5n, false)).toBeUndefined();
    expect(maximumAmount(1n, 20n, 1n, true)).toBeUndefined();
    expect(maximumAmount(20n, 20n, 20n, true)).toBeUndefined();
    expect(maximumAmount(0n, 1n, 100n, false)).toBeUndefined();
});
