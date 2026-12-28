/** Keep the original permission keys for both display and navigation, including the scheme and port. */
export function visibleOrigins(origins: string[], search: string, current?: string) {
    const query = search.trim().toLowerCase();
    const matches = origins.filter((origin) => origin.toLowerCase().includes(query));
    if (!current || !matches.includes(current)) return matches;
    return [current, ...matches.filter((origin) => origin !== current)];
}
