export function updateSelection(current: string[], address: string, checked: boolean): string[] {
    if (!checked) {
        return current.filter((account) => account !== address);
    }
    return current.includes(address) ? current : [...current, address];
}
