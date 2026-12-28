import { useEffect, useRef, useState } from 'react';
import { getCcdDrop } from '@popup/shared/utils/wallet-proxy';

type Drop = Awaited<ReturnType<typeof getCcdDrop>>;

/** TransactionList is keyed by network and account. Never add a late result to a different list. */
export default function useCcdDrop(address: string, addPending: (drop: Drop) => Promise<void>, onError: () => void) {
    const pending = useRef<Drop>();
    const active = useRef(false);
    const mounted = useRef(false);
    const [disabled, setDisabled] = useState(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const request = async () => {
        if (active.current || !mounted.current) return;
        active.current = true;
        setDisabled(true);
        try {
            // If only local storage failed, retry that write without requesting more CCD.
            pending.current = pending.current ?? (await getCcdDrop(address));
            if (mounted.current) await addPending(pending.current);
        } catch {
            active.current = false;
            if (mounted.current) {
                setDisabled(false);
                onError();
            }
        }
    };

    return { request, disabled };
}
