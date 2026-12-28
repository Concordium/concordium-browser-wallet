import type { ExtensionMessageHandler, MessageStatusWrapper } from '@messaging';
import type { RunCondition } from './window-management';

// Permission can change while the issuer prepares its response. Reuse the initial request's
// site and lock check, and keep Chrome's response channel open until both steps settle.
export function createCredentialFinishHandler<T>(
    check: RunCondition<MessageStatusWrapper<undefined>>,
    finish: (payload: T) => Promise<void>
): ExtensionMessageHandler {
    return (input, sender, respond) => {
        const complete = async () => {
            if (!sender.url) return { success: false, message: 'Missing sender URL' };
            const decision = await check(input, sender).catch(() => undefined);
            if (!decision) return { success: false, message: 'Could not verify site permission' };
            if (!decision.run) return decision.response;
            await finish(input.payload);
            return { success: true };
        };

        complete().then(respond, (error: unknown) =>
            respond({
                success: false,
                message: error instanceof Error ? error.message : 'Credential completion failed',
            })
        );
        return true;
    };
}
