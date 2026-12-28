export type Sites = Record<string, string[]>;
export type SiteNetworks = Record<string, Sites>;

// History is only a preference among current grants. Legacy entries preserve their effective selection.
export function resolveSiteAccount(grants: string[] = [], recent: string[] = [], selected?: string) {
    const last = recent.find((address) => grants.includes(address));
    if (last) return last;
    return selected && grants.includes(selected) ? selected : grants[0];
}

export function remember(recent: string[], address: string): string[] {
    return [address, ...recent.filter((other) => other !== address)];
}

// Snapshot existing sites before the global selection moves, including origins without an open tab.
export function reconcileSites(grants: Sites, recent: Sites = {}, selected?: string, credentials?: string[]): Sites {
    const next: Sites = {};
    for (const [origin, addresses] of Object.entries(grants)) {
        const valid = credentials ? addresses.filter((a) => credentials.includes(a)) : addresses;
        const history = (recent[origin] ?? []).filter((a) => valid.includes(a));
        const active = resolveSiteAccount(valid, history, selected);
        if (active) next[origin] = remember(history, active);
    }
    return next;
}
