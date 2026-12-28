import {
    AttributeKeyString,
    AttributeType,
    ConcordiumGRPCWebClient,
    CredentialStatements,
    getVerifiablePresentation,
    IDENTITY_SUBJECT_SCHEMA,
    IdStatement,
    isAccountCredentialStatement,
    isHex,
    isTimestampAttribute,
    StatementTypes,
    TimestampAttribute,
    VerifiablePresentationV1,
    VerificationRequestV1,
    verifyAtomicStatements,
    verifyIdstatement,
    verifyWeb3IdCredentialSignature,
    Web3IdProofInput,
} from '@concordium/web-sdk';
import {
    sessionVerifiableCredentials,
    storedCurrentNetwork,
    storedVerifiableCredentials,
    useIndexedStorage,
} from '@shared/storage/access';

import { APIVerifiableCredential, CredentialProof } from '@concordium/browser-wallet-api-helpers';
import { GRPCTIMEOUT } from '@shared/constants/networkConfiguration';
import { VerifiableCredential } from '@shared/storage/types';
import { addToList, removeFromList, web3IdCredentialLock } from '@shared/storage/update';
import {
    getCredentialRegistryContractAddress,
    getCredentialRegistryIssuerKey,
    getDIDNetwork,
    getPublicKeyfromPublicKeyIdentifierDID,
} from '@shared/utils/verifiable-credential-helpers';
import { parse } from '@shared/utils/payload-helpers';
import { getContextString, hasConsentPrefix, validateVerificationRequest } from '@shared/utils/consent-context';
import { BackgroundResponseStatus, ProofBackgroundResponse } from '@shared/utils/types';
import { ExtensionMessageHandler, InternalMessageType, MessageStatusWrapper } from '@messaging';
import { getNet } from '@shared/utils/network-helpers';
import { WAIT_FOR_CLOSED_POPUP_ITERATIONS, WAIT_FOR_CLOSED_POPUP_TIMEOUT_MS } from '@shared/constants/web3id';
import { Buffer } from 'buffer/';
import { isAgeStatement, SecretStatement } from '@popup/pages/IdProofRequest/DisplayStatement/utils';
import { logError } from '@shared/utils/log-helpers';
import { openWindow, RunCondition, testPopupOpen } from './window-management';
import { checkPresentationAlternatives } from './proof-alternatives';
import bgMessageHandler from './message-handler';

const NO_CREDENTIALS_FIT = 'No temporary credentials fit the given id';
const INVALID_CREDENTIAL_PROOF = 'Invalid credential proof given';
const MISSING_CREDENTIAL_PROOF = 'No credential proof given';

const MAX_U64 = 2n ** 64n - 1n;
const MIN_DATE_ISO = '-262144-01-01T00:00:00Z';
const MAX_DATE_ISO = '+262143-12-31T23:59:59.999999999Z';
const MIN_DATE_TIMESTAMP = Date.parse(MIN_DATE_ISO);
const MAX_DATE_TIMESTAMP = Date.parse(MAX_DATE_ISO);

export async function web3IdAddCredentialFinishHandler(input: {
    credentialHolderIdDID: string;
    proof: CredentialProof;
    randomness: Record<number, string>;
}): Promise<void> {
    const { credentialHolderIdDID, proof, randomness } = input;

    const network = await storedCurrentNetwork.get();

    if (!network) {
        throw new Error('No network chosen');
    }

    const { genesisHash } = network;
    const tempCredentials = await sessionVerifiableCredentials.get(genesisHash);

    if (!tempCredentials) {
        throw new Error(NO_CREDENTIALS_FIT);
    }

    const saved = tempCredentials.find((cred) => cred.credentialSubject.id === credentialHolderIdDID);

    if (!saved) {
        throw new Error(NO_CREDENTIALS_FIT);
    }

    const client = new ConcordiumGRPCWebClient(network.grpcUrl, network.grpcPort, { timeout: GRPCTIMEOUT });
    const issuerContract = getCredentialRegistryContractAddress(saved.issuer);

    if (!proof || !proof.proofValue) {
        throw new Error(MISSING_CREDENTIAL_PROOF);
    }

    if (
        !verifyWeb3IdCredentialSignature({
            globalContext: await client.getCryptographicParameters(),
            signature: proof.proofValue,
            randomness,
            values: saved.credentialSubject.attributes,
            issuerContract,
            issuerPublicKey: await getCredentialRegistryIssuerKey(client, issuerContract),
            holder: getPublicKeyfromPublicKeyIdentifierDID(saved.credentialSubject.id),
        })
    ) {
        throw new Error(INVALID_CREDENTIAL_PROOF);
    }

    const credential: VerifiableCredential = {
        ...saved,
        signature: proof.proofValue,
        randomness,
    };

    await addToList(
        web3IdCredentialLock,
        credential,
        useIndexedStorage(storedVerifiableCredentials, () => Promise.resolve(genesisHash))
    );

    removeFromList(
        web3IdCredentialLock,
        (cred) => cred.credentialSubject.id === credentialHolderIdDID,
        useIndexedStorage(sessionVerifiableCredentials, () => Promise.resolve(genesisHash))
    );
}

function rejectRequest(message: string): { run: false; response: MessageStatusWrapper<undefined> } {
    return {
        run: false,
        response: { success: false, message },
    };
}

// TODO Expose function from SDK and re-use.
function timestampToDate(attribute: TimestampAttribute): Date {
    return new Date(Date.parse(attribute.timestamp));
}

function validateTimestampAttribute(attributeTag: string, attributeValue: AttributeType) {
    if (isTimestampAttribute(attributeValue)) {
        const timestamp = timestampToDate(attributeValue).getTime();
        if (Number.isNaN(timestamp)) {
            return `The attribute [${attributeValue.timestamp}] for key [${attributeTag}] cannot be parsed as a Date.`;
        }

        if (timestamp < MIN_DATE_TIMESTAMP || timestamp > MAX_DATE_TIMESTAMP) {
            return `The attribute [${attributeValue.timestamp}] for key [${attributeTag}] is out of bounds for a Date. The Date must be between ${MIN_DATE_ISO} and ${MAX_DATE_ISO}`;
        }
    }
    return undefined;
}

function validateIntegerAttribute(attributeTag: string, attributeValue: AttributeType): string | undefined {
    if (typeof attributeValue === 'bigint' && (attributeValue < 0 || attributeValue > MAX_U64)) {
        return `The attribute [${attributeValue}] for key [${attributeTag}] is out of bounds for a u64 integer.`;
    }
    return undefined;
}

function validateStringAttribute(attributeTag: string, attributeValue: AttributeType): string | undefined {
    if (typeof attributeValue === 'string' && Buffer.from(attributeValue, 'utf-8').length > 31) {
        return `The attribute [${attributeValue}] for key [${attributeTag}] is greater than 31 bytes.`;
    }
    return undefined;
}

function validateAttributeBounds(
    attributeTag: string,
    attributeValue: AttributeType
): { error: false } | { error: true; message: string } {
    if (
        typeof attributeValue !== 'string' &&
        typeof attributeValue !== 'bigint' &&
        !isTimestampAttribute(attributeValue)
    ) {
        return { error: true, message: 'Unsupported attribute type' };
    }

    const stringError = validateStringAttribute(attributeTag, attributeValue);
    if (stringError) {
        return { error: true, message: stringError };
    }

    const integerError = validateIntegerAttribute(attributeTag, attributeValue);
    if (integerError) {
        return { error: true, message: integerError };
    }

    const timestampError = validateTimestampAttribute(attributeTag, attributeValue);
    if (timestampError) {
        return { error: true, message: timestampError };
    }

    return { error: false };
}

/**
 * Run condition which ensures that the web3IdCredential request is valid.
 */
export const runIfValidWeb3IdCredentialRequest: RunCondition<MessageStatusWrapper<undefined>> = async (msg) => {
    const credential: APIVerifiableCredential = parse(msg.payload.credential);
    const network = await storedCurrentNetwork.get();

    if (!network) {
        throw new Error('No network chosen');
    }

    const net = getNet(network);

    try {
        if (
            !credential.type.includes('VerifiableCredential') ||
            !credential.type.includes('ConcordiumVerifiableCredential')
        ) {
            return rejectRequest('Credential does not have the correct type');
        }

        const credNetwork = getDIDNetwork(credential.issuer);
        if (net.toLowerCase() !== credNetwork) {
            return rejectRequest(`Credential issuer network is not the same as the current wallet network`);
        }

        for (const [attributeKey, attributeValue] of Object.entries(credential.credentialSubject.attributes)) {
            const validationResult = validateAttributeBounds(attributeKey, attributeValue);
            if (validationResult.error) {
                return rejectRequest(validationResult.message);
            }
        }

        return { run: true };
    } catch (e) {
        return rejectRequest(`Credential is not well-formed: ${(e as Error).message}`);
    }
};

type Web3IdProofInputV1 = {
    commitmentInputs: VerifiablePresentationV1.CommitmentInput[];
    request: {
        proofClaims: VerifiablePresentationV1.SubjectClaims[];
        requestRaw: string;
    };
};

async function createAuditableWeb3ProofV1({
    commitmentInputs,
    request: { proofClaims, requestRaw },
}: Web3IdProofInputV1): Promise<ProofBackgroundResponse<VerifiablePresentationV1.Type>> {
    const network = await storedCurrentNetwork.get();

    if (!network) {
        throw new Error('No network chosen');
    }

    const grpc = new ConcordiumGRPCWebClient(network.grpcUrl, network.grpcPort, { timeout: GRPCTIMEOUT });

    const requestParsed = VerificationRequestV1.fromJSON(parse(requestRaw));

    let presentation: VerifiablePresentationV1.Type;
    try {
        presentation = await VerifiablePresentationV1.createFromAnchor(
            grpc,
            requestParsed,
            proofClaims,
            commitmentInputs,
            []
        );
    } catch (e) {
        throw new Error('Error creating verifiable presentation from anchor');
    }

    return {
        status: BackgroundResponseStatus.Success,
        proof: presentation,
    };
}

async function createWeb3Proof(input: Web3IdProofInput): Promise<ProofBackgroundResponse<string>> {
    const proof = getVerifiablePresentation(input);
    return {
        status: BackgroundResponseStatus.Success,
        proof: proof.toString(),
    };
}

export const createWeb3IdProofHandler: ExtensionMessageHandler = (msg, _sender, respond) => {
    const parsedPayload: Web3IdProofInput & Web3IdProofInputV1 = parse(msg.payload);
    const proofHandler = parsedPayload.request.requestRaw ? createAuditableWeb3ProofV1 : createWeb3Proof;
    proofHandler(parsedPayload)
        .then(respond)
        .catch((e: Error) => respond({ status: BackgroundResponseStatus.Error, error: e.message }));
    return true;
};

const convertWeb3IdV1ToOldProof = (verificationRequestV1: string): CredentialStatements =>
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

/**
 * @param allowEmptyStatements V1 requests may have claims without statements, e.g. a consent request that only needs a
 * proof made with the user's identity. The rules for those are checked by `validateVerificationRequest`.
 */
const validateWeb3IdCredentialStatements = (
    challenge: string,
    statements: CredentialStatements,
    allowEmptyStatements = false
) => {
    if (!isHex(challenge) || challenge.length !== 64) {
        return rejectRequest(`Challenge is invalid, it should be 32 bytes as a HEX encoded string`);
    }

    try {
        // The `verifyAtomicStatements` method only verifies the bounds of the statement variables when it has the
        // schema available. So we manually do this check here, even though it ideally be moved to the SDK.
        for (const stat of statements) {
            for (const atomicStatement of stat.statement) {
                if (atomicStatement.type === StatementTypes.AttributeInRange) {
                    const lowerValidationResult = validateAttributeBounds(
                        atomicStatement.attributeTag,
                        atomicStatement.lower
                    );
                    if (lowerValidationResult.error) {
                        return rejectRequest(lowerValidationResult.message);
                    }

                    const upperValidationResult = validateAttributeBounds(
                        atomicStatement.attributeTag,
                        atomicStatement.upper
                    );
                    if (upperValidationResult.error) {
                        return rejectRequest(upperValidationResult.message);
                    }
                }

                if (
                    StatementTypes.AttributeInSet === atomicStatement.type ||
                    StatementTypes.AttributeNotInSet === atomicStatement.type
                ) {
                    for (const setItem of atomicStatement.set) {
                        const validationResult = validateAttributeBounds(atomicStatement.attributeTag, setItem);
                        if (validationResult.error) {
                            return rejectRequest(validationResult.message);
                        }
                    }
                }
            }
        }

        // If a statement does not verify, an error is thrown.
        statements
            .filter((credStatement) => !allowEmptyStatements || credStatement.statement.length > 0)
            .every((credStatement) =>
                isAccountCredentialStatement(credStatement)
                    ? verifyAtomicStatements(credStatement.statement, IDENTITY_SUBJECT_SCHEMA) &&
                      verifyIdstatement(credStatement.statement as IdStatement)
                    : verifyAtomicStatements(credStatement.statement)
            );

        const noEmptyQualifier = statements.every((credStatement) => credStatement.idQualifier.issuers.length > 0);
        if (!noEmptyQualifier) {
            return rejectRequest(`Statements must have at least 1 possible identity provider / issuer`);
        }

        // Needs explicit type
        // { run: true } converted to type { run: boolean }, but expected type { run: true }
        return { run: true } as { run: true };
    } catch (e) {
        return rejectRequest(`Statement is not well-formed: ${(e as Error).message}`);
    }
};

export const runIfValidWeb3IdProof: RunCondition<MessageStatusWrapper<undefined>> = async (msg) => {
    if (msg.payload.accountAddress !== undefined && msg.payload.anyOf === undefined) {
        return rejectRequest('An account address requires a proof alternatives request');
    }
    if (msg.payload.anyOf !== undefined) {
        const { version, anyOf, challenge, statements, verificationRequestV1 } = msg.payload;
        // A V1 anchor covers one exact request. Never reinterpret it as a choice of statements.
        if (
            version !== 0 ||
            statements !== undefined ||
            verificationRequestV1 !== undefined ||
            typeof challenge !== 'string' ||
            typeof anyOf !== 'string'
        ) {
            return rejectRequest('Invalid proof alternatives request');
        }
        try {
            const alternatives: CredentialStatements[] = parse(anyOf);
            checkPresentationAlternatives(alternatives, msg.payload.accountAddress);
            for (const option of alternatives) {
                const result = validateWeb3IdCredentialStatements(challenge, option);
                if (!result.run) {
                    return result;
                }
            }
            return { run: true };
        } catch (e) {
            return rejectRequest(`Invalid proof alternatives: ${(e as Error).message}`);
        }
    }

    if (msg.payload.version === 0) {
        return validateWeb3IdCredentialStatements(msg.payload.challenge, parse(msg.payload.statements));
    }

    if (msg.payload.version === 1) {
        // Helper function with old payload structure for validation reuse
        // Can be used in this way, because new subject claims is same as old ones
        // And if mapping of new ones will fail, this will also validate proper payload structure
        const statements = convertWeb3IdV1ToOldProof(msg.payload.verificationRequestV1);

        // Create Hex placeholder for validation pass
        const challenge = 'A'.repeat(64);

        const statementsResult = validateWeb3IdCredentialStatements(challenge, statements, true);
        if (!statementsResult.run) {
            return statementsResult;
        }

        const requestError = validateVerificationRequest(
            VerificationRequestV1.fromJSON(parse(msg.payload.verificationRequestV1))
        );
        if (requestError) {
            return rejectRequest(requestError);
        }

        return statementsResult;
    }

    return rejectRequest(`Web3Id request unknown version`);
};

/**
 * Wait until there are no popups open, or until the number of iterations supplied
 * have been waited out. One check is attempted every 100ms.
 *
 * NOTE: We do this because we have found no better way to wait for the extension
 * window to be closed from the verifiable credential list. It signals the background
 * script and then closes, but it can take some time for it to close.
 * @param waitIterations number of iterations before escaping the waiting
 */
async function waitForClosedPopup(waitIterations: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        let escapeCounter = 0;
        setTimeout(async function waitForClosed() {
            const isOpen = await testPopupOpen();
            if (!isOpen) {
                resolve();
            } else {
                if (escapeCounter > waitIterations) {
                    reject();
                }
                escapeCounter += 1;
                setTimeout(waitForClosed, WAIT_FOR_CLOSED_POPUP_TIMEOUT_MS);
            }
        }, WAIT_FOR_CLOSED_POPUP_TIMEOUT_MS);
    });
}

async function loadWeb3IdBackup(calledFromFullscreenWindow: boolean): Promise<void> {
    if (!calledFromFullscreenWindow) {
        await waitForClosedPopup(WAIT_FOR_CLOSED_POPUP_ITERATIONS);
    }
    await openWindow();
    bgMessageHandler.sendInternalMessage(InternalMessageType.ImportWeb3IdBackup);
}

export const loadWeb3IdBackupHandler: ExtensionMessageHandler = (_msg, _sender, respond) => {
    const calledFromFullscreenWindow = _msg.payload as boolean;
    loadWeb3IdBackup(calledFromFullscreenWindow);
    respond(undefined);
};

/**
 * Check if the web3IdProof payload statements are an "Age proof"
 * i.e. it is a single account credential statement with a single atomic statement, which is an age statement.
 * n.b. We have this to filter some request to a special page for age statements.
 */
export function isAgeProof(payload: {
    statements: string;
    verificationRequestV1: string;
    version: number;
    anyOf?: string;
}): boolean {
    try {
        // The single-age shortcut cannot display alternatives.
        if (payload.anyOf !== undefined) {
            return false;
        }
        let statements: CredentialStatements = [];
        if (payload.version === 0) statements = parse(payload.statements);
        if (payload.version === 1) {
            // A consent request must show its message, which the age proof page does not do.
            const contextString = getContextString(
                VerificationRequestV1.fromJSON(parse(payload.verificationRequestV1))
            );
            if (contextString !== undefined && hasConsentPrefix(contextString)) {
                return false;
            }
            statements = convertWeb3IdV1ToOldProof(payload.verificationRequestV1);
        }

        const credentialStatement = statements[0];

        if (!(statements.length === 1 && isAccountCredentialStatement(credentialStatement))) {
            return false;
        }

        const atomicStatement = credentialStatement.statement[0];

        return (
            credentialStatement.statement.length === 1 &&
            atomicStatement.type === StatementTypes.AttributeInRange &&
            atomicStatement.attributeTag === AttributeKeyString.dob &&
            isAgeStatement(atomicStatement as SecretStatement)
        );
    } catch (e) {
        logError(e);
        return false;
    }
}
