import type { ConfirmedIdentity, RecoveryProviderError } from '@shared/storage/types';

const PROVIDER_TIMEOUT_MS = 15000;

type LookupResult =
    | { kind: 'found'; idObject: ConfirmedIdentity['idObject'] }
    | { kind: 'missing' }
    | { kind: 'failed'; errorCode: RecoveryProviderError };

/** Keep the request URL (including the recovery proof) and response body out of diagnostics. */
export async function lookupIdentity(url: string, signal: AbortSignal): Promise<LookupResult> {
    const request = new AbortController();
    const cancel = () => request.abort();
    signal.addEventListener('abort', cancel);
    const timer = setTimeout(cancel, PROVIDER_TIMEOUT_MS);
    try {
        const response = await fetch(url, { signal: request.signal });
        // Only 404 means an unused index. Stop on other errors instead of sending another 19 requests.
        if (response.status === 404) {
            return { kind: 'missing' };
        }
        if (response.status !== 200) {
            return { kind: 'failed', errorCode: response.status };
        }

        const idObject: ConfirmedIdentity['idObject'] = await response.json();
        if (
            idObject?.v !== 0 ||
            typeof idObject.value?.preIdentityObject?.idCredPub !== 'string' ||
            !Number.isInteger(idObject.value?.attributeList?.maxAccounts) ||
            typeof idObject.value?.signature !== 'string'
        ) {
            return { kind: 'failed', errorCode: 'invalidResponse' };
        }
        return { kind: 'found', idObject };
    } catch (error) {
        // The caller checks the user cancellation signal before handling the result.
        if (request.signal.aborted) {
            return { kind: 'failed', errorCode: 'timeout' };
        }
        return { kind: 'failed', errorCode: error instanceof SyntaxError ? 'invalidResponse' : 'network' };
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
    }
}
