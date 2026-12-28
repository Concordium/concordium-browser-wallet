import React from 'react';
import { AccountInfo } from '@concordium/web-sdk';
import TokenAmountView, { TokenAmountViewProps } from './View';
import { useTokenInfo } from './util';
import useTransferBalance, { CcdBalanceType } from './useTransferBalance';

type Props = Omit<TokenAmountViewProps, 'tokens' | 'accountTokens' | 'balance' | 'onSelectToken' | 'ccdBalance'> & {
    /** The account info of the account to take the amount from */
    accountInfo: AccountInfo;
    /** The ccd balance to use. Defaults to 'available' */
    ccdBalance?: CcdBalanceType;
};

/**
 * TokenAmount component renders a form for transferring tokens with an amount field and optionally a receiver field.
 *
 * @example
 * const formMethods = useForm<AmountReceiveForm>();
 * const tokens = [{
 *   id: '',
 *   contract: ContractAddress.create(1),
 *   metadata: { symbol: 'wETH', name: 'Wrapped Ether', decimals: 18 },
 * }];
 *
 * // Usage with token picker & receiver
 * <TokenAmount
 *   buttonMaxLabel="Max"
 *   fee={CcdAmount.fromMicroCcd(1000n)}
 *   form={formMethods}
 *   receiver
 * />
 *
 * // Usage with CCD token
 * const formMethods = useForm<AmountForm>();
 * <TokenAmount
 *   buttonMaxLabel="Max"
 *   fee={CcdAmount.fromMicroCcd(1000n)}
 *   form={formMethods}
 *   token="ccd"
 * />
 *
 * // Usage with CIS2 token + receiver
 * const formMethods = useForm<AmountReceiveForm>();
 * <TokenAmount
 *   buttonMaxLabel="Max"
 *   fee={CcdAmount.fromMicroCcd(1000n)}
 *   form={formMethods}
 *   receiver
 *   token="cis2"
 *   address={{ id: '', contract: ContractAddress.create(1) }}
 * />
 */
export default function TokenAmount({ accountInfo, ccdBalance = 'available', ...props }: Props) {
    const { token } = props.form.watch();
    const tokenInfo = useTokenInfo(accountInfo.accountAddress);
    const tokenBalance = useTransferBalance(accountInfo, ccdBalance, token);

    if (tokenInfo.loading) {
        return null;
    }

    return (
        <TokenAmountView
            {...(props as TokenAmountViewProps)}
            tokens={tokenInfo.value}
            balance={tokenBalance}
            ccdBalance={accountInfo.accountAvailableBalance}
        />
    );
}
