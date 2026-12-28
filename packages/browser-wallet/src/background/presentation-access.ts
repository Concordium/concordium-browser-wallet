import type { MessageStatusWrapper } from '@messaging';
import { getGenesisHash } from '@shared/storage/access';
import type { HandleResponse, RunCondition } from './window-management';

type AccessCheck = RunCondition<MessageStatusWrapper<undefined>>;

/** The background retains the original message across the prompt. Never take the origin or network from the page. */
export function createPresentationAccess(checkSite: AccessCheck, checkAccount: AccessCheck) {
    const networks = new WeakMap<object, string>();
    const denied = { success: false, message: 'Account connection unavailable' } as const;
    const check: AccessCheck = async (msg, sender) => {
        if (msg.payload.accountAddress === undefined) {
            return checkSite(msg, sender);
        }
        try {
            const network = await getGenesisHash();
            const permission = await checkAccount(msg, sender);
            if (permission.run && network === (await getGenesisHash())) {
                networks.set(msg, network);
                return { run: true };
            }
        } catch {
            // A failed permission lookup must not fall back to a site-only request.
        }
        return { run: false, response: denied };
    };

    // A connection may have been revoked or the wallet locked while the user reviewed the proof.
    const respond: HandleResponse<MessageStatusWrapper<unknown>> = async (
        response: MessageStatusWrapper<unknown>,
        msg,
        sender
    ) => {
        if (msg.payload.accountAddress === undefined || !response?.success) {
            return response;
        }
        const network = networks.get(msg);
        networks.delete(msg);
        try {
            if (network && (await checkAccount(msg, sender)).run && network === (await getGenesisHash())) {
                return response;
            }
        } catch {
            // Storage may no longer be available after a wallet reset.
        }
        return denied;
    };
    return { check, respond };
}
