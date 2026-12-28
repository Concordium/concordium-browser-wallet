import { useEffect, useState } from 'react';
import type { ConcordiumGRPCClient } from '@concordium/web-sdk';

// Scope both the rendered value and late responses to the exact network, credential and attempt.
export default function useRegistryQuery<T>(
    client: ConcordiumGRPCClient,
    id: string | undefined,
    load: (client: ConcordiumGRPCClient, id: string) => Promise<T>,
    attempt = 0
) {
    const [result, setResult] = useState<{
        client: ConcordiumGRPCClient;
        id: string;
        attempt: number;
        value?: T;
        failed: boolean;
    }>();
    useEffect(() => {
        if (!id) return undefined;
        let active = true;
        const request = { client, id, attempt };
        load(client, id)
            .then((value) => {
                if (active) setResult({ ...request, value, failed: value === undefined });
            })
            .catch(() => {
                if (active) setResult({ ...request, failed: true });
            });
        return () => {
            active = false;
        };
    }, [id, client, load, attempt]);
    return result?.client === client && result.id === id && result.attempt === attempt ? result : undefined;
}
