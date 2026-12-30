import React, { useContext, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useLocation } from 'react-router-dom';
import { useAtomValue, useSetAtom } from 'jotai';
import { Trans, useTranslation } from 'react-i18next';
import {
    AttributeKey,
    CommitmentInput,
    ConcordiumHdWallet,
    createAccountDID,
    isAccountCredentialStatement,
    isVerifiableCredentialStatement,
    Network,
    RequestStatement,
    VerifiablePresentationV1,
    VerificationRequestV1,
} from '@concordium/web-sdk';
import { noOp } from 'wallet-common-helpers';

import { grpcClientAtom, networkConfigurationAtom } from '@popup/store/settings';
import { credentialsAtom } from '@popup/store/account';
import { addToastAtom } from '@popup/state';
import { identityProvidersAtom } from '@popup/store/identity';
import { useDecryptedSeedPhrase } from '@popup/shared/utils/seed-phrase-helpers';
import { getGlobal, getNet } from '@shared/utils/network-helpers';
import { displayUrl } from '@popup/shared/utils/string-helpers';
import {
    storedVerifiableCredentialsAtom,
    storedVerifiableCredentialSchemasAtom,
} from '@popup/store/verifiable-credential';
import { useConfirmedIdentities } from '@popup/shared/utils/identity-helpers';
import { parse } from '@shared/utils/payload-helpers';
import {
    ConfirmedIdentity,
    VerifiableCredential,
    VerifiableCredentialStatus,
    WalletCredential,
} from '@shared/storage/types';
import type { ProofAlternative } from '@concordium/browser-wallet-api-helpers';
import { approvedProof, ProofOptions } from '@popup/shared/ProofOptions';
import {
    usePresentationAccounts,
    usePresentationSelection,
    usePresentationStatuses,
} from '@popup/shared/utils/usePresentationSelection';
import { proveWeb3Request } from '@shared/utils/proof-helpers';
import { classifyVerificationRequest, PresentationRequestKind } from '@shared/utils/consent-context';
import Page from '@popup/popupX/shared/Page';
import { fullscreenPromptContext } from '@popup/popupX/page-layouts/FullscreenPromptLayout';
import Button from '@popup/popupX/shared/Button';
import Text from '@popup/popupX/shared/Text';

import { ProofStatusPrompt } from '../IdProofRequest/IdProofRequest';

import {
    createWeb3IdDIDFromCredential,
    getAccountCredentialCommitmentInput,
    getAccountCredentialCommitmentInputV1,
    getAccountCredentialsWithMatchingIssuer,
    getActiveWeb3IdCredentialsWithMatchingIssuer,
    getIdentitiesWithMatchingIssuer,
    getIdentityCommitmentInput,
    getViableAccountCredentialsForStatement,
    getViableIdentitiesForStatement,
    getViableWeb3IdCredentialsForStatement,
    getWeb3CommitmentInput,
    StatementWithSource,
} from './utils';
import { DisplayCredentialStatement } from './DisplayStatement';
import ConsentMessage from './ConsentMessage';

type Props = {
    onSubmit(presentationString: string | ProofAlternative<string>): void;
    onReject(reason?: string): void;
};

interface Location {
    state: {
        payload: {
            challenge: string;
            statements: string;
            anyOf?: string;
            accountAddress?: string;
            url: string;
            verificationRequestV1: string;
            version: number;
        };
    };
}

function getIdFromCredential(
    cred: WalletCredential | VerifiableCredential | ConfirmedIdentity,
    statement: StatementWithSource,
    net: Network
): string {
    if (statement.source?.includes('identityCredential')) {
        return (cred as ConfirmedIdentity).index.toString();
    }

    if (isVerifiableCredentialStatement(statement)) {
        return createWeb3IdDIDFromCredential(cred as VerifiableCredential, net);
    }

    return createAccountDID(net, (cred as WalletCredential).credId);
}

function findCredentialsForStatementIssuer(
    statement: StatementWithSource,
    credentials: WalletCredential[],
    identities: ConfirmedIdentity[],
    verifiableCredentials: VerifiableCredential[],
    statuses: Record<string, VerifiableCredentialStatus | undefined> | undefined
) {
    if (statement.source?.includes('identityCredential')) {
        return getIdentitiesWithMatchingIssuer(statement, identities);
    }
    if (isAccountCredentialStatement(statement)) {
        return getAccountCredentialsWithMatchingIssuer(statement, credentials);
    }

    if (isVerifiableCredentialStatement(statement)) {
        return getActiveWeb3IdCredentialsWithMatchingIssuer(statement, verifiableCredentials, statuses);
    }

    return undefined;
}

function DisplayNotProvable({
    onClick,
    title,
    dappName,
    statement,
    net,
    statuses,
}: {
    onClick: () => void;
    title: string;
    dappName: string;
    statement: StatementWithSource;
    net: Network;
    statuses: Record<string, VerifiableCredentialStatus | undefined> | undefined;
}) {
    const { t } = useTranslation('x', { keyPrefix: 'prompts.verifiablePresentationRequest' });
    const credentials = useAtomValue(credentialsAtom);
    const identities = useConfirmedIdentities();
    const verifiableCredentials = useAtomValue(storedVerifiableCredentialsAtom);
    const validCredentials = findCredentialsForStatementIssuer(
        statement,
        credentials,
        identities.value,
        verifiableCredentials.value,
        statuses
    );

    return (
        <Page>
            <Page.Top heading={title} />
            <div className="verifiable-presentation-request__statement-container">
                {validCredentials && validCredentials?.length === 0 && (
                    <p className="verifiable-presentation-request__not-provable-description bodyM ">
                        {t('descriptions.noCredentialsForThatIssuer')}
                    </p>
                )}
                {validCredentials && validCredentials?.length > 0 && (
                    <>
                        <p className="verifiable-presentation-request__not-provable-description bodyM ">
                            {t('descriptions.unableToProve')}
                        </p>
                        <DisplayCredentialStatement
                            className="m-t-10:not-first"
                            dappName={dappName}
                            validCredentials={validCredentials}
                            credentialStatement={statement}
                            net={net}
                            setChosenId={noOp}
                            chosenId={getIdFromCredential(validCredentials[0], statement, net)}
                            showDescription={false}
                        />
                    </>
                )}
            </div>
            <Page.Footer>
                <Button.Main variant="secondary" onClick={onClick} label={t('reject')} />
            </Page.Footer>
        </Page>
    );
}

const getStatementsFromVerificationRequestV1 = (verificationRequestV1: string) =>
    VerificationRequestV1.fromJSON(parse(verificationRequestV1)).subjectClaims.map(
        ({ statements, issuers, source }) => ({
            statement: statements,
            source,
            idQualifier: {
                type: 'cred',
                issuers: issuers.map((issuer) => issuer.index),
            },
        })
    );

export default function VerifiablePresentationRequest({ onReject, onSubmit }: Props) {
    const { state } = useLocation() as Location;
    const {
        statements: rawStatements,
        anyOf,
        accountAddress,
        challenge,
        url,
        verificationRequestV1: rawVerificationRequestV1,
        version,
    } = state.payload;
    const { onClose, withClose } = useContext(fullscreenPromptContext);
    const { t } = useTranslation('x', { keyPrefix: 'prompts.verifiablePresentationRequest' });
    const network = useAtomValue(networkConfigurationAtom);
    const client = useAtomValue(grpcClientAtom);
    const addToast = useSetAtom(addToastAtom);
    const providers = useAtomValue(identityProvidersAtom);
    const recoveryPhrase = useDecryptedSeedPhrase((e) => addToast(e.message));
    const dappName = displayUrl(url);
    const [creatingProof, setCreatingProof] = useState<boolean>(false);
    const net = getNet(network);
    const [proof, setProof] = useState<Promise<string | ProofAlternative<string>>>();

    const groups: StatementWithSource[][] = useMemo(() => {
        if (version === 0 && anyOf) {
            return parse(anyOf);
        }
        if (version === 0 && rawStatements) {
            return [parse(rawStatements)];
        }
        if (version === 1 && rawVerificationRequestV1) {
            return [getStatementsFromVerificationRequestV1(rawVerificationRequestV1)];
        }
        return [[]];
    }, [version, rawStatements, rawVerificationRequestV1, anyOf]);

    const requestKind = useMemo<PresentationRequestKind>(() => {
        if (version === 1 && rawVerificationRequestV1) {
            return classifyVerificationRequest(VerificationRequestV1.fromJSON(parse(rawVerificationRequestV1)));
        }
        return { kind: 'identity' };
    }, [version, rawVerificationRequestV1]);

    const verifiableCredentialSchemas = useAtomValue(storedVerifiableCredentialSchemasAtom);
    const identities = useConfirmedIdentities();
    const credentials = useAtomValue(credentialsAtom);
    const verifiableCredentials = useAtomValue(storedVerifiableCredentialsAtom);

    const statuses = usePresentationStatuses(
        client,
        verifiableCredentials.loading ? undefined : verifiableCredentials.value
    );

    const accounts = usePresentationAccounts(credentials, anyOf !== undefined, accountAddress);
    const candidates = useMemo(() => {
        if (identities.loading || verifiableCredentials.loading || !statuses) {
            return undefined;
        }
        return groups.map((group) =>
            group.map((statement) => {
                if (statement.source?.includes('identityCredential')) {
                    return getViableIdentitiesForStatement(statement, identities.value);
                }
                if (isAccountCredentialStatement(statement)) {
                    return getViableAccountCredentialsForStatement(statement, identities.value, accounts);
                }
                if (isVerifiableCredentialStatement(statement)) {
                    return getViableWeb3IdCredentialsForStatement(statement, verifiableCredentials.value, statuses);
                }
                throw new Error('Unknown statement type');
            })
        );
    }, [
        groups,
        accounts,
        identities.loading,
        identities.value,
        verifiableCredentials.loading,
        verifiableCredentials.value,
        statuses,
    ]);

    const {
        choice,
        statements,
        validCredentials: validCredentialsOrIdentities,
        ids,
        setChosenId,
        displayKey,
        displayed,
        onDisplay,
        currentStatementIndex,
        setCurrentStatementIndex,
        canProve,
    } = usePresentationSelection<StatementWithSource, WalletCredential | VerifiableCredential | ConfirmedIdentity>(
        groups,
        candidates,
        anyOf !== undefined,
        (cred, statement) => getIdFromCredential(cred, statement, net)
    );

    const waitingForDisplay =
        !!choice && canProve && isVerifiableCredentialStatement(statements[currentStatementIndex]) && !displayed;
    const handleSubmit = async () => {
        if (!recoveryPhrase) {
            throw new Error('Missing recovery phrase');
        }
        if (!network) {
            throw new Error('Network is not specified');
        }

        const global = await getGlobal(client);
        const wallet = ConcordiumHdWallet.fromHex(recoveryPhrase, net);

        const accountCredentialCommitment = (statement: StatementWithSource, index: number) => {
            const requestStatement = { statement: statement.statement, id: ids[index] };

            return {
                requestStatement,
                commitmentInput: getAccountCredentialCommitmentInput(
                    requestStatement,
                    wallet,
                    identities.value,
                    accounts
                ),
            };
        };

        const web3Commitment = (statement: StatementWithSource, index: number) => {
            const cred = verifiableCredentials.value.find((c) => c.id === ids[index]);

            if (!cred) {
                throw new Error('The credential was not found for a statement');
            }

            const requestStatement = { statement: statement.statement, id: ids[index], type: cred.type };

            return {
                requestStatement,
                commitmentInput: getWeb3CommitmentInput(cred, wallet),
            };
        };

        const accountCommitmentV1 = (statement: StatementWithSource, index: number) => {
            const requestStatement = { statement: statement.statement, id: ids[index] };
            const { chosenAttributes, providerIndex, credRegId } = getAccountCredentialCommitmentInputV1(
                requestStatement,
                identities.value,
                credentials
            );
            return {
                requestStatement: VerifiablePresentationV1.createAccountClaims(
                    getNet(network),
                    credRegId,
                    providerIndex,
                    VerifiablePresentationV1.revealRequestedStatements(
                        statement.statement as VerificationRequestV1.RequestedStatement<AttributeKey>[],
                        chosenAttributes
                    )
                ),
                commitmentInput: getAccountCredentialCommitmentInput(
                    requestStatement,
                    wallet,
                    identities.value,
                    credentials
                ),
            };
        };

        const identityCommitmentV1 = (statement: StatementWithSource, index: number) => {
            const identity = identities.value.find((id) => id.index === Number(ids[index]));

            if (!identity) {
                throw new Error('Identity was not find');
            }

            return {
                requestStatement: VerifiablePresentationV1.createIdentityClaims(
                    getNet(network),
                    identity.providerIndex,
                    VerifiablePresentationV1.revealRequestedStatements(
                        statement.statement as VerificationRequestV1.RequestedStatement<AttributeKey>[],
                        identity.idObject.value.attributeList.chosenAttributes
                    )
                ),
                commitmentInput: getIdentityCommitmentInput(wallet, identity, credentials, providers),
            };
        };

        const getCommitmentHandler = (statement: StatementWithSource) => {
            if (statement.source?.includes('identityCredential')) return identityCommitmentV1;
            if (statement.source?.includes('accountCredential')) return accountCommitmentV1;
            if (isAccountCredentialStatement(statement)) return accountCredentialCommitment;
            return web3Commitment;
        };

        const commitments = statements.map((statement, index) => getCommitmentHandler(statement)(statement, index));

        const parsedStatements: (RequestStatement | VerifiablePresentationV1.SubjectClaims)[] = commitments.map(
            ({ requestStatement }) => requestStatement
        );
        const commitmentInputs: (CommitmentInput | VerifiablePresentationV1.CommitmentInput)[] = commitments.map(
            ({ commitmentInput }) => commitmentInput
        );

        const request = {
            challenge,
            credentialStatements: parsedStatements,
            requestRaw: rawVerificationRequestV1,
            proofClaims: parsedStatements,
        };

        return approvedProof(await proveWeb3Request(request, commitmentInputs, global), choice);
    };

    useEffect(() => onClose(onReject), [onClose, onReject]);

    // The background rejects invalid consent requests before the prompt opens. This is a second guard, so that an
    // invalid consent can never be shown as an ordinary request.
    useEffect(() => {
        if (requestKind.kind === 'invalidConsent') {
            withClose(onReject)(`Invalid consent context: ${requestKind.error}`);
        }
    }, [requestKind]);

    if (requestKind.kind === 'invalidConsent') {
        return null;
    }

    if (
        verifiableCredentials.loading ||
        verifiableCredentialSchemas.loading ||
        identities.loading ||
        !validCredentialsOrIdentities ||
        !ids.length
    ) {
        return null;
    }

    const isConsent = requestKind.kind === 'consent' || requestKind.kind === 'consentWithProofs';
    const title = isConsent ? t('consent.title') : t('title');
    const statusMessages = isConsent
        ? {
              inProgress: t('consent.status.inProgress'),
              success: t('consent.status.success'),
              failed: t('consent.status.failed'),
          }
        : undefined;
    let headerKey: 'header' | 'consent.header' | 'consent.headerWithProofs' = 'header';
    if (requestKind.kind === 'consent') {
        headerKey = 'consent.header';
    } else if (requestKind.kind === 'consentWithProofs') {
        headerKey = 'consent.headerWithProofs';
    }

    if (choice && !canProve) {
        return (
            <Page>
                <Page.Top heading={title} />
                <Text.Main>{dappName}</Text.Main>
                <ProofOptions choice={choice} accountAddress={accountAddress} disabled />
                <Page.Footer>
                    <Button.Main variant="secondary" onClick={() => withClose(onReject)()} label={t('reject')} />
                </Page.Footer>
            </Page>
        );
    }

    if (!canProve) {
        return (
            <DisplayNotProvable
                onClick={withClose(onReject)}
                title={title}
                dappName={dappName}
                net={net}
                statement={statements[validCredentialsOrIdentities.findIndex((v) => !v.length)]}
                statuses={statuses}
            />
        );
    }

    return (
        <>
            <ProofStatusPrompt<string | ProofAlternative<string>>
                proof={proof}
                onSuccess={onSubmit}
                onError={onReject}
                onClose={withClose(noOp)}
                messages={statusMessages}
            />
            <Page className="verifiable-presentation-request">
                <Page.Top heading={title} />
                <Text.Main>
                    <Trans
                        t={t}
                        i18nKey={headerKey}
                        components={{ 1: <span className="white" /> }}
                        values={{ dappName }}
                    />
                </Text.Main>
                {(requestKind.kind === 'consent' || requestKind.kind === 'consentWithProofs') && (
                    <ConsentMessage
                        format={requestKind.format}
                        message={requestKind.message}
                        withProofs={requestKind.kind === 'consentWithProofs'}
                    />
                )}
                {currentStatementIndex === 0 && (
                    <ProofOptions choice={choice} accountAddress={accountAddress} disabled={creatingProof} />
                )}
                <DisplayCredentialStatement
                    dappName={dappName}
                    validCredentials={validCredentialsOrIdentities[currentStatementIndex]}
                    credentialStatement={statements[currentStatementIndex]}
                    net={net}
                    key={displayKey}
                    displayKey={choice ? displayKey : undefined}
                    onDisplay={onDisplay}
                    chosenId={ids[currentStatementIndex]}
                    setChosenId={setChosenId}
                />
                <Page.Footer>
                    <div className="verifiable-presentation-request__progress">
                        {statements.length > 1 &&
                            statements.map((_, i) => (
                                <Button.Base
                                    // eslint-disable-next-line react/no-array-index-key
                                    key={i}
                                    className={clsx(
                                        'verifiable-presentation-request__progress-dot',
                                        currentStatementIndex === i &&
                                            'verifiable-presentation-request__progress-dot--active'
                                    )}
                                    disabled={creatingProof || (!!choice && i > currentStatementIndex)}
                                    onClick={() => setCurrentStatementIndex(i)}
                                />
                            ))}
                    </div>
                    <Button.Main
                        variant="secondary"
                        disabled={creatingProof}
                        onClick={() => withClose(onReject)()}
                        label={t('reject')}
                    />
                    {currentStatementIndex > 0 && (
                        <Button.Main
                            variant="secondary"
                            disabled={creatingProof}
                            onClick={() => setCurrentStatementIndex(currentStatementIndex - 1)}
                            label={t('back')}
                        />
                    )}
                    {currentStatementIndex === statements.length - 1 ? (
                        <Button.Main
                            onClick={() => {
                                setCreatingProof(true);
                                setProof(handleSubmit());
                            }}
                            disabled={creatingProof || !canProve || waitingForDisplay}
                            label={requestKind.kind === 'consentWithProofs' ? t('authorise') : t('approve')}
                        />
                    ) : (
                        <Button.Main
                            disabled={creatingProof || waitingForDisplay}
                            onClick={() => setCurrentStatementIndex(currentStatementIndex + 1)}
                            label={t('continue')}
                        />
                    )}
                </Page.Footer>
            </Page>
        </>
    );
}
