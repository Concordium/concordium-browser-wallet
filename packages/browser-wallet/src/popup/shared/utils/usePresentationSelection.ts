import { useEffect, useMemo, useState } from 'react';
import { ConcordiumGRPCClient } from '@concordium/web-sdk';
import {
    CreationStatus,
    VerifiableCredential,
    VerifiableCredentialStatus,
    WalletCredential,
} from '@shared/storage/types';
import { getVerifiableCredentialStatus } from '@shared/utils/verifiable-credential-helpers';
import { useProofChoice } from '../ProofOptions';

// Use the same account set for matching, the selector and the final commitment lookup.
export function usePresentationAccounts(credentials: WalletCredential[], isAnyOf: boolean, accountAddress?: string) {
    return useMemo(() => {
        if (!isAnyOf) {
            return credentials;
        }
        return credentials.filter(
            (cred) =>
                cred.status === CreationStatus.Confirmed &&
                (accountAddress === undefined || cred.address === accountAddress)
        );
    }, [credentials, isAnyOf, accountAddress]);
}

/** Never match a new request against a late status lookup for a different network or set of credentials. */
export function usePresentationStatuses(client: ConcordiumGRPCClient, credentials?: VerifiableCredential[]) {
    const [result, setResult] = useState<{
        client: ConcordiumGRPCClient;
        credentials: VerifiableCredential[];
        statuses: Record<string, VerifiableCredentialStatus>;
    }>();
    useEffect(() => {
        if (!credentials) {
            return undefined;
        }
        let current = true;
        const requests = credentials.map(async ({ id }) => {
            const status = await getVerifiableCredentialStatus(client, id).catch(
                () => VerifiableCredentialStatus.Pending
            );
            return [id, status] as const;
        });
        Promise.all(requests).then((entries) => {
            if (current) {
                setResult({ client, credentials, statuses: Object.fromEntries(entries) });
            }
        });
        return () => {
            current = false;
        };
    }, [client, credentials]);
    return result?.client === client && result.credentials === credentials ? result.statuses : undefined;
}

/**
 * Each row is a complete alternative. Each statement in a row needs a credential satisfying all
 * its predicates together. Do not pool candidates across statements or across alternatives.
 */
export function usePresentationSelection<S, C>(
    groups: S[][],
    candidates: C[][][] | undefined,
    isAnyOf: boolean,
    getId: (credential: C, statement: S) => string
) {
    const choice = useProofChoice(
        isAnyOf ? candidates?.map((row) => row.length > 0 && row.every((matches) => matches.length > 0)) : undefined
    );
    const option = choice?.index ?? 0;
    const [review, setReview] = useState<{ option: number; page: number; ids: string[] }>();
    const statements = groups[Math.max(0, option)];
    const validCredentials = candidates?.[Math.max(0, option)];
    const previous = review?.option === option ? review : undefined;
    const ids =
        validCredentials?.map((matches, i) => {
            const selected = previous?.ids[i];
            if (selected && matches.some((cred) => getId(cred, statements[i]) === selected)) {
                return selected;
            }
            return matches.length ? getId(matches[0], statements[i]) : '';
        }) ?? [];
    // A different option (or a removed credential) must start a fresh review at its first claim.
    const currentStatementIndex = previous && previous.ids.every((id, i) => id === ids[i]) ? previous.page : 0;
    const setCurrentStatementIndex = (page: number) => setReview({ option, page, ids });
    const setChosenId = (id: string) => {
        const next = [...ids];
        next[currentStatementIndex] = id;
        setReview({ option, page: currentStatementIndex, ids: next });
    };
    // A Web3 credential can still be loading its schema after the statement is matched.
    const [displayed, setDisplayed] = useState<string>();
    const displayKey = `${option}-${currentStatementIndex}-${ids[currentStatementIndex]}`;
    return {
        displayKey,
        displayed: displayed === displayKey,
        onDisplay: setDisplayed,
        choice: choice && {
            ...choice,
            select: (index: number) => {
                setReview(undefined);
                choice.select(index);
            },
        },
        statements,
        validCredentials,
        canProve: option >= 0 && ids.length > 0 && ids.every(Boolean),
        ids,
        currentStatementIndex,
        setCurrentStatementIndex,
        setChosenId,
    };
}
