import { reconcileSites, remember, resolveSiteAccount } from '@shared/siteAccounts';

const game = 'https://game.example';
const other = 'https://game.example:8443';
const grants = { [game]: ['A', 'B'], [other]: ['A', 'B'] };

describe('Site account history', () => {
    it('migrates old grants before a switch, including other ports and sites that are not open', () => {
        const recent = reconcileSites(grants, {}, 'A');
        recent[game] = remember(recent[game], 'B');
        const restored = reconcileSites(grants, JSON.parse(JSON.stringify(recent)), 'B');
        expect(restored).toEqual({ [game]: ['B', 'A'], [other]: ['A'] });
        expect(grants[game]).toEqual(['A', 'B']);
    });

    it('retains the previous site account on a wallet-only switch to C', () => {
        expect(resolveSiteAccount(grants[game], ['B', 'A'], 'C')).toBe('B');
        expect(reconcileSites(grants, { [game]: ['B', 'A'] }, 'C')[game]).toEqual(['B', 'A']);
    });

    it('removes revoked, empty and disconnected entries without reviving them on reconnect', () => {
        const history = { [game]: ['B', 'A'], [other]: ['B'] };
        const revoked = reconcileSites({ [game]: ['A'] }, history, 'B');
        expect(revoked).toEqual({ [game]: ['A'] });
        expect(reconcileSites(grants, revoked, 'B')[game]).toEqual(['A']);
        expect(reconcileSites({ [game]: [] }, history)).toEqual({});
        expect(resolveSiteAccount([], ['B'], 'B')).toBeUndefined();
    });

    it('filters missing credentials and falls back to a valid grant', () => {
        expect(reconcileSites(grants, { [game]: ['B'] }, 'B', ['A'])).toEqual({ [game]: ['A'], [other]: ['A'] });
        expect(reconcileSites(grants, {}, 'B', [])).toEqual({});
        expect(resolveSiteAccount(['A'], ['B'], 'C')).toBe('A');
    });

    it('tracks each account at most once and keeps the latest valid fallback', () => {
        const recent = remember(remember(['A', 'C'], 'B'), 'C');
        expect(recent).toEqual(['C', 'B', 'A']);
        expect(resolveSiteAccount(['A', 'B'], recent, 'A')).toBe('B');
    });
});
