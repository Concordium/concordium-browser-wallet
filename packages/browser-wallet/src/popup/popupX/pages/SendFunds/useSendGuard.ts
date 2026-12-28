import { useRef, useState } from 'react';

type Submission = 'ready' | 'sending' | 'insufficientFunds' | 'unconfirmed';

/** A non-local error may occur after broadcast. Never automatically retry or invite another click. */
export default function useSendGuard(onBusy?: (busy: boolean) => void) {
    const locked = useRef(false);
    const [status, setStatus] = useState<Submission>('ready');
    const run = async (submit: () => Promise<void>, isInsufficient: (error: unknown) => boolean) => {
        if (locked.current) return;
        locked.current = true;
        setStatus('sending');
        onBusy?.(true);
        try {
            await submit();
            // Keep the guard until navigation unmounts the confirmation.
        } catch (error) {
            if (isInsufficient(error)) {
                locked.current = false;
                setStatus('insufficientFunds');
            } else {
                setStatus('unconfirmed');
            }
            onBusy?.(false);
        }
    };
    return { run, status, disabled: status === 'sending' || status === 'unconfirmed' };
}
