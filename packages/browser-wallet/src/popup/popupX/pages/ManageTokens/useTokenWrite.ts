import { useEffect, useRef } from 'react';

/** Keep an editor open until its storage write succeeds. Ignore completions after leaving the account. */
export default function useTokenWrite(account: string, onFailure: () => void) {
    const writes = useRef(new Set<string>());
    useEffect(
        () => () => {
            writes.current = new Set();
        },
        [account]
    );

    return async (key: string, save: () => Promise<void>, onSuccess: () => void) => {
        const pending = writes.current;
        if (pending.has(key)) return;
        pending.add(key);
        try {
            await save();
        } catch {
            if (writes.current === pending) onFailure();
            return;
        } finally {
            pending.delete(key);
        }
        if (writes.current === pending) onSuccess();
    };
}
