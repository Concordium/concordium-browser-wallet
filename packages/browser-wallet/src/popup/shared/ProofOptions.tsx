import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProofAlternative } from '@concordium/browser-wallet-api-helpers';
import type { MessageStatusWrapper } from '@messaging';

/** Both proof APIs must keep eligibility local. Only an explicit proof error may add a reason.
 * Legacy buttons pass their click event to the callback, which is never an error message.
 */
export function proofPromptHandlers<T>(respond: (response: MessageStatusWrapper<T>) => void) {
    return {
        onSubmit: (result: T) => respond({ success: true, result }),
        onReject: (reason?: string) =>
            respond({
                success: false,
                message:
                    typeof reason === 'string' && reason
                        ? `Proof generation was rejected: ${reason}`
                        : 'Proof generation was rejected',
            }),
    };
}

interface Choice {
    index: number;
    available: number[];
    select(index: number): void;
}

/** Preserve original indices even when earlier alternatives cannot be proven. No match is local to the popup. */
export function useProofChoice(matches?: boolean[]): Choice | undefined {
    const [selected, select] = useState<number>();
    if (!matches) {
        return undefined;
    }
    const available = matches.flatMap((match, index) => (match ? [index] : []));
    const index = selected !== undefined && matches[selected] ? selected : available[0] ?? -1;
    return { index, available, select };
}

/** Bind the result to the option that was approved, even if wallet state changes during proof generation. */
export function approvedProof<T>(proof: T, choice?: Choice): T | ProofAlternative<T> {
    if (!choice) {
        return proof;
    }
    if (!choice.available.includes(choice.index)) {
        throw new Error('No matching proof option');
    }
    return { alternativeIndex: choice.index, proof };
}

export function ProofOptions({
    choice,
    disabled,
    accountAddress,
}: {
    choice?: Choice;
    disabled: boolean;
    accountAddress?: string;
}) {
    const { t } = useTranslation('shared', { keyPrefix: 'proofOptions' });
    if (!choice) {
        return null;
    }
    const account = accountAddress !== undefined && (
        <p style={{ overflowWrap: 'anywhere' }}>{t('account', { accountAddress })}</p>
    );
    if (!choice.available.length) {
        return (
            <div role="status">
                {account}
                <p>{t(accountAddress === undefined ? 'none' : 'noneForAccount')}</p>
            </div>
        );
    }
    const option = (index: number) => t('option', { number: index + 1 });
    return (
        <div className="m-t-10">
            {account}
            {choice.available.length === 1 ? (
                <strong>{option(choice.index)}</strong>
            ) : (
                <label>
                    {t('choose')}{' '}
                    <select
                        value={choice.index}
                        onChange={(event) => choice.select(Number(event.target.value))}
                        disabled={disabled}
                    >
                        {choice.available.map((i) => (
                            <option key={i} value={i}>
                                {option(i)}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <p>{t('notice')}</p>
        </div>
    );
}
