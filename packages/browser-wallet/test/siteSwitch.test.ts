import { AccountSwitch, planSwitch, sameSiteTab, switchAction } from '@shared/siteSwitch';

const site = { id: 1, windowId: 1, origin: 'https://game.example', documentToken: 'one' };
const request: AccountSwitch = { address: 'B', genesisHash: 'network', site, approved: ['A'], action: 'approve' };

describe('Switching from the wallet account picker', () => {
    it('prompts only for an additional account or explicit connect action', () => {
        expect(switchAction(undefined, 'B')).toBe('wallet');
        expect(switchAction([], 'B')).toBe('wallet');
        expect(switchAction([], 'B', true)).toBe('ask');
        expect(switchAction(['A'], 'B')).toBe('ask');
        expect(switchAction(['A', 'B'], 'B')).toBe('select');
    });

    it('keeps previous grants on approval and never adds an address on wallet-only selection', () => {
        expect(planSwitch(request, ['A'], 'A')).toEqual({ notify: true, grants: ['A', 'B'] });
        expect(planSwitch({ ...request, action: 'wallet' }, ['A'], 'A')).toEqual({ notify: false });
        expect(planSwitch({ ...request, action: 'select' }, ['A'], 'A')).toBeUndefined();
    });

    it('does not repeat events or modify grants on an already approved switch', () => {
        const approved = ['A', 'B'];
        const select = { ...request, approved, action: 'select' as const };
        expect(planSwitch(select, approved, 'A')).toEqual({ notify: true });
        expect(planSwitch(select, approved, 'B')).toEqual({ notify: false });
    });

    it('rejects changed permissions, including a revoked site, and stale page contexts', () => {
        expect(planSwitch(request, undefined, 'A')).toBeUndefined();
        expect(planSwitch(request, [], 'A')).toBeUndefined();
        expect(planSwitch(request, ['A', 'C'], 'A')).toBeUndefined();
        expect(sameSiteTab(site, { ...site })).toBe(true);
        expect(sameSiteTab(site, undefined)).toBe(false);
        expect(sameSiteTab(site, { ...site, documentToken: 'two' })).toBe(false);
        expect(sameSiteTab(site, { ...site, origin: 'https://game.example:8080' })).toBe(false);
        expect(sameSiteTab(site, { ...site, id: 2 })).toBe(false);
        expect(sameSiteTab(site, { ...site, windowId: 2 })).toBe(false);
    });
});
