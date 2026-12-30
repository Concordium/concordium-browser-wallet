import {
    AccountAddress,
    AtomicStatementV2,
    CredentialStatements,
    IdStatement,
    isAccountCredentialStatement,
    isVerifiableCredentialStatement,
    StatementTypes,
    verifyIdstatement,
} from '@concordium/web-sdk';

// Bound the extra credential matching work. Check every option before looking at the user's credentials.
function checkAlternatives<T>(alternatives: T[][]): void {
    if (!Array.isArray(alternatives) || alternatives.length < 1 || alternatives.length > 8) {
        throw new Error('Expected between 1 and 8 proof alternatives');
    }
    for (const option of alternatives) {
        if (!Array.isArray(option) || option.length === 0) {
            throw new Error('Each proof alternative must contain statements');
        }
    }
}

function checkPredicates(statements: AtomicStatementV2[]) {
    if (!Array.isArray(statements) || !statements.length) {
        throw new Error('Expected a non-empty list of predicates');
    }
    for (const predicate of statements) {
        if (
            (predicate.type === StatementTypes.AttributeInSet || predicate.type === StatementTypes.AttributeNotInSet) &&
            !Array.isArray(predicate.set)
        ) {
            throw new Error('Expected a set of values');
        }
        // Reveals require a separate, explicit request. An unavailable predicate must never turn into a disclosure.
        if (predicate.type === StatementTypes.RevealAttribute) {
            throw new Error('Proof alternatives cannot reveal attributes');
        }
        if (
            typeof predicate.attributeTag !== 'string' ||
            !predicate.attributeTag ||
            predicate.attributeTag in Object.prototype
        ) {
            throw new Error('Invalid attribute tag');
        }
    }
}

export function checkIdAlternatives(alternatives: IdStatement[]) {
    checkAlternatives(alternatives);
    for (const option of alternatives) {
        checkPredicates(option);
        verifyIdstatement(option);
    }
}

function isIndex(value: bigint) {
    return typeof value === 'bigint' && value >= 0n && value < 2n ** 64n;
}

/** V0 alternatives have explicit issuer constraints and cannot select a V1 commitment handler. */
export function checkPresentationAlternatives(alternatives: CredentialStatements[], accountAddress?: unknown) {
    checkAlternatives(alternatives);
    if (accountAddress !== undefined) {
        if (typeof accountAddress !== 'string') {
            throw new Error('Invalid account address');
        }
        AccountAddress.fromBase58(accountAddress);
    }
    for (const option of alternatives) {
        // A standalone Web3 ID credential cannot establish which account is paying.
        if (accountAddress !== undefined && !option.some(isAccountCredentialStatement)) {
            throw new Error('Each account-bound alternative must include an account credential statement');
        }
        for (const claim of option) {
            if ('source' in claim || !Array.isArray(claim.idQualifier.issuers) || !claim.idQualifier.issuers.length) {
                throw new Error('Expected a credential qualifier with at least one issuer');
            }
            if (isAccountCredentialStatement(claim)) {
                if (!claim.idQualifier.issuers.every((id) => Number.isInteger(id) && id >= 0 && id <= 0xffffffff)) {
                    throw new Error('Invalid identity provider');
                }
            } else if (
                !isVerifiableCredentialStatement(claim) ||
                !claim.idQualifier.issuers.every(({ index, subindex }) => isIndex(index) && isIndex(subindex))
            ) {
                throw new Error('Invalid Web3 ID issuer');
            }
            checkPredicates(claim.statement);
        }
    }
}
