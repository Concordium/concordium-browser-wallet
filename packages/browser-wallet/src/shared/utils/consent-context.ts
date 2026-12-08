/**
 * Consent requests for V1 verifiable presentations (human-in-the-loop consent).
 *
 * A dApp asks the user to approve an action by sending a verification request whose ContextString has the form
 * `consent:<format>:<message>`, optionally together with attribute statements. The ContextString is signed into the
 * proof, so it is only ever parsed for display here and never altered.
 *
 * Ported from the Concordium ID App (`src/utils/consentContext.ts`), so both wallets accept and reject the same
 * consent messages.
 */

export const CONSENT_PREFIX = 'consent:';

/** Formats the wallet can show. `text` is shown literally, `markdown` as a safe subset (see consent-markdown.ts). */
export const SUPPORTED_CONSENT_FORMATS = ['text', 'markdown'] as const;
export type ConsentFormat = typeof SUPPORTED_CONSENT_FORMATS[number];

/** The limit counts Unicode code points (`[...message].length`), not UTF-16 units. */
export const MAX_CONSENT_CODE_POINTS = 2000;

/**
 * Characters that can hide or reorder text: bidi controls, zero-width characters, and control characters other than
 * tab (U+0009), line feed (U+000A) and carriage return (U+000D).
 */
export const UNSAFE_CONSENT_CHARACTERS =
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/;

export type ConsentContextError =
    | 'UNSUPPORTED_CONSENT_FORMAT'
    | 'EMPTY_CONSENT_MESSAGE'
    | 'CONSENT_TOO_LONG'
    | 'CONSENT_UNSAFE_CHARACTERS';

export type ParsedContext =
    | { type: 'ordinary'; originalContext: string }
    | { type: 'consent'; format: ConsentFormat; content: string; originalContext: string }
    | { type: 'invalid'; error: ConsentContextError; originalContext: string };

/** Whether a ContextString claims to be a consent request, valid or not. Leading whitespace is allowed. */
export function hasConsentPrefix(context: string): boolean {
    return context.replace(/^\s+/, '').startsWith(CONSENT_PREFIX);
}

/** Parse a ContextString into an ordinary context, a consent message, or an invalid consent. */
export function parseConsentContext(context: string): ParsedContext {
    const originalContext = context;
    // Leading whitespace and line breaks are allowed before the prefix.
    const trimmedStart = context.replace(/^\s+/, '');

    if (!trimmedStart.startsWith(CONSENT_PREFIX)) {
        return { type: 'ordinary', originalContext };
    }

    const afterPrefix = trimmedStart.slice(CONSENT_PREFIX.length);
    const formatEnd = afterPrefix.indexOf(':');
    const format = formatEnd === -1 ? '' : afterPrefix.slice(0, formatEnd);

    if (!(SUPPORTED_CONSENT_FORMATS as readonly string[]).includes(format)) {
        return { type: 'invalid', error: 'UNSUPPORTED_CONSENT_FORMAT', originalContext };
    }

    // Remove one optional initial line break; keep everything else as sent.
    const content = afterPrefix.slice(formatEnd + 1).replace(/^\r?\n/, '');

    if (!content.trim()) {
        return { type: 'invalid', error: 'EMPTY_CONSENT_MESSAGE', originalContext };
    }

    // Rejected, never truncated: the signed message must be shown in full.
    if ([...content].length > MAX_CONSENT_CODE_POINTS) {
        return { type: 'invalid', error: 'CONSENT_TOO_LONG', originalContext };
    }

    if (UNSAFE_CONSENT_CHARACTERS.test(content)) {
        return { type: 'invalid', error: 'CONSENT_UNSAFE_CHARACTERS', originalContext };
    }

    return { type: 'consent', format: format as ConsentFormat, content, originalContext };
}

/**
 * The parts of a `VerificationRequestV1.Type` that are read here. Kept structural so it can be used with both the SDK
 * type and plain objects in tests.
 */
export type VerificationRequestLike = {
    context: { given: { label: string; context: unknown }[] };
    subjectClaims: { source: readonly string[]; statements: readonly unknown[] }[];
};

/** The ContextString of a verification request, if any. */
export function getContextString(request: VerificationRequestLike): string | undefined {
    const entry = request.context.given.find((item) => item.label === 'ContextString');
    return typeof entry?.context === 'string' ? entry.context : undefined;
}

export type PresentationRequestKind =
    | { kind: 'consent'; format: ConsentFormat; message: string }
    | { kind: 'consentWithProofs'; format: ConsentFormat; message: string }
    | { kind: 'invalidConsent'; error: ConsentContextError }
    | { kind: 'identity' };

const hasStatements = (request: VerificationRequestLike) =>
    request.subjectClaims.some((claim) => claim.statements.length > 0);

/**
 * Decide what the prompt shows for a verification request.
 * - No consent prefix in the ContextString: an ordinary request.
 * - A consent prefix that does not parse: an invalid consent request, whatever statements it carries, so it can never
 *   fall through to an ordinary request and hide the consent from the user.
 * - A valid consent with no statements: consent only.
 * - A valid consent with statements: consent plus proofs, both shown.
 *
 * The message comes from the same request that is passed to proof generation, so what the user reads is the
 * ContextString that gets signed.
 */
export function classifyVerificationRequest(request: VerificationRequestLike): PresentationRequestKind {
    const contextString = getContextString(request);
    if (contextString === undefined) {
        return { kind: 'identity' };
    }

    const parsed = parseConsentContext(contextString);
    if (parsed.type === 'ordinary') {
        return { kind: 'identity' };
    }
    if (parsed.type === 'invalid') {
        return { kind: 'invalidConsent', error: parsed.error };
    }
    if (hasStatements(request)) {
        return { kind: 'consentWithProofs', format: parsed.format, message: parsed.content };
    }
    return { kind: 'consent', format: parsed.format, message: parsed.content };
}

/**
 * Check the rules a V1 verification request must meet before it is shown to the user. Returns an error message for
 * the dApp, or undefined if the request is valid.
 *
 * - A request must have at least one subject claim.
 * - Each claim without statements must accept an identity credential. Without a statement proof, nothing ties an
 *   account credential claim to its on-chain attestations, so the claim would prove nothing. A verifier checks each
 *   claim on its own, so this is checked per claim, not for the request as a whole.
 * - A ContextString with the consent prefix must parse as a consent message.
 */
export function validateVerificationRequest(request: VerificationRequestLike): string | undefined {
    if (request.subjectClaims.length === 0) {
        return 'Request has no subject claims';
    }

    const invalidClaimIndex = request.subjectClaims.findIndex(
        (claim) => claim.statements.length === 0 && !claim.source.includes('identityCredential')
    );
    if (invalidClaimIndex !== -1) {
        return `Subject claim ${invalidClaimIndex} has no statements, so it must accept an identityCredential`;
    }

    const contextString = getContextString(request);
    if (contextString !== undefined) {
        const parsed = parseConsentContext(contextString);
        if (parsed.type === 'invalid') {
            return `Invalid consent context: ${parsed.error}`;
        }
    }

    return undefined;
}
