export type SiteTab = { id: number; windowId: number; origin: string; documentToken: string };

export type AccountSwitch = {
    address: string;
    genesisHash: string;
    site?: SiteTab;
    approved?: string[];
    action: 'select' | 'approve' | 'wallet';
};

export async function activeSiteTab(): Promise<SiteTab | undefined> {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab?.id === undefined || !tab.url || tab.pendingUrl || !/^https?:\/\//.test(tab.url)) {
        return undefined;
    }
    // The token belongs to the isolated top-level content script and changes even on a same-origin reload.
    const documentToken = await chrome.tabs
        .sendMessage(tab.id, { querySiteDocument: true }, { frameId: 0 })
        .catch(() => undefined);
    if (typeof documentToken !== 'string') return undefined;
    return { id: tab.id, windowId: tab.windowId, origin: new URL(tab.url).origin, documentToken };
}

export function sameSiteTab(before: SiteTab, after?: SiteTab) {
    return (
        before.id === after?.id &&
        before.windowId === after.windowId &&
        before.origin === after.origin &&
        before.documentToken === after.documentToken
    );
}

export function switchAction(approved: string[] | undefined, address: string, explicit = false) {
    if (approved?.includes(address)) return 'select';
    if (explicit || approved?.length) return 'ask';
    return 'wallet';
}

export function planSwitch(request: AccountSwitch, current: string[] | undefined, selected?: string) {
    const { action, address, approved, site } = request;
    if (action === 'wallet') return { notify: false };
    if (!site || JSON.stringify(approved) !== JSON.stringify(current)) return undefined;
    const connected = current ?? [];
    const previous = selected && connected.includes(selected) ? selected : connected[0];
    if (action === 'select' && connected.includes(address)) return { notify: previous !== address };
    if (action === 'approve' && !connected.includes(address)) return { notify: true, grants: [...connected, address] };
    return undefined;
}
