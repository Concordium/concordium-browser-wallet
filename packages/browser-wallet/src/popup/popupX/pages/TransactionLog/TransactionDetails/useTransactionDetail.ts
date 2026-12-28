import { useEffect, useState } from 'react';

export default function useTransactionDetail<T>(load: () => Promise<T | null>) {
    const [attempt, setAttempt] = useState(0);
    const [response, setResponse] = useState<{ load: typeof load; attempt: number; value?: T | null }>();
    useEffect(() => {
        let current = true;
        load()
            .then((value) => {
                if (current) setResponse({ load, attempt, value });
            })
            .catch(() => {
                if (current) setResponse({ load, attempt });
            });
        return () => {
            current = false;
        };
    }, [load, attempt]);
    // Hide the previous result synchronously on a route, account or network change.
    const result = response?.load === load && response.attempt === attempt ? response : undefined;
    return { loading: !result, value: result?.value, retry: () => setAttempt((n) => n + 1) };
}
