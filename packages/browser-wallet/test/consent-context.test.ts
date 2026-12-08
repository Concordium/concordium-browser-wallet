import {
    classifyVerificationRequest,
    getContextString,
    hasConsentPrefix,
    MAX_CONSENT_CODE_POINTS,
    parseConsentContext,
    validateVerificationRequest,
    VerificationRequestLike,
} from '../src/shared/utils/consent-context';

type Claim = VerificationRequestLike['subjectClaims'][number];

const ageStatement = {
    type: 'AttributeInRange',
    attributeTag: 'dob',
    lower: '18000101',
    upper: '20071119',
};

const claim = (statements: unknown[] = [], source: string[] = ['identityCredential']): Claim => ({
    source,
    statements,
});

const request = (contextString: string | undefined, subjectClaims: Claim[] = [claim()]): VerificationRequestLike => ({
    context: {
        given: [
            { label: 'Nonce', context: 'abc' },
            { label: 'ConnectionID', context: 'topic' },
            ...(contextString === undefined ? [] : [{ label: 'ContextString', context: contextString }]),
            { label: 'ResourceID', context: '/api/v1/verify/id-proof' },
        ],
    },
    subjectClaims,
});

describe('parseConsentContext', () => {
    it('treats a string without the prefix as an ordinary context', () => {
        expect(parseConsentContext('ID Proof Verification')).toEqual({
            type: 'ordinary',
            originalContext: 'ID Proof Verification',
        });
    });

    it('parses a text consent and removes one line break after the prefix', () => {
        expect(parseConsentContext('consent:text:\nI authorize cancellation.')).toMatchObject({
            type: 'consent',
            format: 'text',
            content: 'I authorize cancellation.',
        });
    });

    it('ignores leading whitespace before the prefix', () => {
        expect(parseConsentContext('\n   consent:text:Hello')).toMatchObject({ type: 'consent', content: 'Hello' });
        expect(hasConsentPrefix('\n   consent:text:Hello')).toBe(true);
        expect(hasConsentPrefix('my consent:text:Hello')).toBe(false);
    });

    it('keeps all spacing and further line breaks in the message', () => {
        const message = '\nHotel:    Copenhagen Marriott\n\n  Fee:  EUR 75 – Café ✓\n';
        expect(parseConsentContext(`consent:text:\n${message}`)).toMatchObject({ content: message });
    });

    it('keeps the original string unchanged', () => {
        const original = '  consent:text:\nI agree';
        expect(parseConsentContext(original).originalContext).toBe(original);
    });

    it('accepts markdown', () => {
        expect(parseConsentContext('consent:markdown:\n## Title')).toMatchObject({
            type: 'consent',
            format: 'markdown',
            content: '## Title',
        });
    });

    it('rejects an unknown format or a missing colon', () => {
        expect(parseConsentContext('consent:html:<b>x</b>')).toMatchObject({ error: 'UNSUPPORTED_CONSENT_FORMAT' });
        expect(parseConsentContext('consent:text')).toMatchObject({ error: 'UNSUPPORTED_CONSENT_FORMAT' });
        expect(parseConsentContext('consent:')).toMatchObject({ error: 'UNSUPPORTED_CONSENT_FORMAT' });
    });

    it('rejects an empty or whitespace-only message', () => {
        expect(parseConsentContext('consent:text:')).toMatchObject({ error: 'EMPTY_CONSENT_MESSAGE' });
        expect(parseConsentContext('consent:text:\n   \n')).toMatchObject({ error: 'EMPTY_CONSENT_MESSAGE' });
    });
});

describe.each(['text', 'markdown'] as const)('consent message limits (%s)', (format) => {
    const parse = (message: string) => parseConsentContext(`consent:${format}:${message}`);

    it('accepts exactly 2,000 characters', () => {
        expect(MAX_CONSENT_CODE_POINTS).toBe(2000);
        expect(parse('a'.repeat(2000))).toMatchObject({ type: 'consent' });
    });

    it('rejects 2,001 characters as too long', () => {
        expect(parse('a'.repeat(2001))).toMatchObject({ type: 'invalid', error: 'CONSENT_TOO_LONG' });
    });

    it('counts code points, not UTF-16 units', () => {
        expect(parse('😀'.repeat(2000))).toMatchObject({ type: 'consent' });
        expect(parse('😀'.repeat(2001))).toMatchObject({ error: 'CONSENT_TOO_LONG' });
    });

    it('rejects a right-to-left override', () => {
        expect(parse('Pay \u202Eevil')).toMatchObject({ type: 'invalid', error: 'CONSENT_UNSAFE_CHARACTERS' });
    });

    it('rejects a zero-width space', () => {
        expect(parse('I agree\u200B')).toMatchObject({ error: 'CONSENT_UNSAFE_CHARACTERS' });
    });

    it.each(['\u0000', '\u001B', '\u007F', '\u0085', '\u061C', '\u2066', '\uFEFF'])(
        'rejects hidden character %j',
        (char) => {
            expect(parse(`a${char}b`)).toMatchObject({ error: 'CONSENT_UNSAFE_CHARACTERS' });
        }
    );

    it('accepts line breaks and tabs', () => {
        expect(parse('line one\nline two\r\nline three\tend')).toMatchObject({ type: 'consent' });
    });
});

describe('classifyVerificationRequest', () => {
    it('returns consent for a consent prefix with no statements', () => {
        expect(classifyVerificationRequest(request('consent:text:\nI agree'))).toEqual({
            kind: 'consent',
            format: 'text',
            message: 'I agree',
        });
    });

    it('returns markdown consent with its format', () => {
        expect(classifyVerificationRequest(request('consent:markdown:\n# Hi'))).toEqual({
            kind: 'consent',
            format: 'markdown',
            message: '# Hi',
        });
    });

    it('returns consentWithProofs for a valid consent combined with statements', () => {
        expect(
            classifyVerificationRequest(request('consent:text:\nPurchase flight SK123', [claim([ageStatement])]))
        ).toEqual({ kind: 'consentWithProofs', format: 'text', message: 'Purchase flight SK123' });
    });

    it('returns invalidConsent for a malformed consent, with or without statements', () => {
        expect(classifyVerificationRequest(request('consent:html:\n<b>Hi</b>'))).toEqual({
            kind: 'invalidConsent',
            error: 'UNSUPPORTED_CONSENT_FORMAT',
        });
        expect(classifyVerificationRequest(request('consent:text:\n   ', [claim([ageStatement])]))).toEqual({
            kind: 'invalidConsent',
            error: 'EMPTY_CONSENT_MESSAGE',
        });
    });

    it('returns identity for an ordinary request or one without a ContextString', () => {
        expect(classifyVerificationRequest(request('My shop', [claim([ageStatement])]))).toEqual({
            kind: 'identity',
        });
        expect(classifyVerificationRequest(request(undefined))).toEqual({ kind: 'identity' });
    });

    it('reads the ContextString from the given context', () => {
        expect(getContextString(request('consent:text:x'))).toBe('consent:text:x');
        expect(getContextString(request(undefined))).toBeUndefined();
    });
});

describe('validateVerificationRequest', () => {
    it('rejects a request with no subject claims', () => {
        expect(validateVerificationRequest(request(undefined, []))).toBe('Request has no subject claims');
        expect(validateVerificationRequest(request('consent:text:I agree', []))).toBe('Request has no subject claims');
    });

    it('rejects a request without statements that only accepts account credentials', () => {
        const accountOnly = [claim([], ['accountCredential'])];
        expect(validateVerificationRequest(request(undefined, accountOnly))).toMatch(/identityCredential/);
        expect(validateVerificationRequest(request('consent:text:I agree', accountOnly))).toMatch(/identityCredential/);
    });

    it('accepts a claim without statements that accepts identity credentials', () => {
        expect(validateVerificationRequest(request('consent:text:I agree', [claim()]))).toBeUndefined();
        expect(
            validateVerificationRequest(
                request('consent:text:I agree', [claim([], ['accountCredential', 'identityCredential'])])
            )
        ).toBeUndefined();
    });

    it('accepts account credentials on claims with statements', () => {
        expect(
            validateVerificationRequest(request(undefined, [claim([ageStatement], ['accountCredential'])]))
        ).toBeUndefined();
        expect(
            validateVerificationRequest(request('consent:text:I agree', [claim([ageStatement], ['accountCredential'])]))
        ).toBeUndefined();
    });

    it('checks each claim, not the request as a whole', () => {
        // Another claim with statements does not make an empty account-only claim valid.
        expect(
            validateVerificationRequest(
                request(undefined, [claim([ageStatement], ['accountCredential']), claim([], ['accountCredential'])])
            )
        ).toBe('Subject claim 1 has no statements, so it must accept an identityCredential');
        // Nor does another claim that accepts identity credentials.
        expect(
            validateVerificationRequest(
                request(undefined, [claim([], ['accountCredential']), claim([], ['identityCredential'])])
            )
        ).toBe('Subject claim 0 has no statements, so it must accept an identityCredential');
        // An empty identity claim next to a claim with statements is fine.
        expect(
            validateVerificationRequest(
                request('consent:text:I agree', [claim([ageStatement], ['accountCredential']), claim()])
            )
        ).toBeUndefined();
    });

    it.each([
        ['consent:html:<b>x</b>', 'UNSUPPORTED_CONSENT_FORMAT'],
        ['consent:text:  ', 'EMPTY_CONSENT_MESSAGE'],
        [`consent:text:${'a'.repeat(2001)}`, 'CONSENT_TOO_LONG'],
        ['consent:text:I agree\u200B', 'CONSENT_UNSAFE_CHARACTERS'],
    ])('rejects the invalid consent context %#', (context, error) => {
        expect(validateVerificationRequest(request(context))).toBe(`Invalid consent context: ${error}`);
    });

    it('accepts an ordinary context', () => {
        expect(validateVerificationRequest(request('My shop', [claim([ageStatement])]))).toBeUndefined();
    });
});
