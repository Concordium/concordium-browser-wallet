import { useEffect, useState } from 'react';

/**
 * Retrieves the URL of the tab that is currently open.
 * @returns the URL origin, as a string, of the tab that is currently open
 */
export async function getCurrentOpenTabUrl(): Promise<string | undefined> {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = tabs[0]?.url;
    if (!url) {
        return undefined;
    }
    return new URL(url).origin;
}

export function watchCurrentOrigin(onChange: (origin?: string) => void) {
    // Every window has an active tab. Re-query the focused window and ignore out-of-order replies.
    let revision = 0;
    const refresh = () => {
        revision += 1;
        const request = revision;
        getCurrentOpenTabUrl()
            .catch(() => undefined)
            .then((origin) => {
                if (revision === request) onChange(origin);
            });
    };
    const onUpdated = (_id: number, change: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
        if (tab.active && change.url !== undefined) refresh();
    };
    chrome.tabs.onActivated.addListener(refresh);
    chrome.windows.onFocusChanged.addListener(refresh);
    chrome.tabs.onUpdated.addListener(onUpdated);
    refresh();
    return () => {
        revision += 1;
        chrome.tabs.onActivated.removeListener(refresh);
        chrome.windows.onFocusChanged.removeListener(refresh);
        chrome.tabs.onUpdated.removeListener(onUpdated);
    };
}

export function useCurrentOpenTabUrl(): string | undefined {
    const [url, setUrl] = useState<string>();
    useEffect(() => watchCurrentOrigin(setUrl), []);
    return url;
}
