import { chrome as browser } from 'jest-chrome';
import { visibleOrigins } from '@popup/popupX/pages/ConnectedSites/origins';
import { watchCurrentOrigin } from '@popup/shared/utils/tabs';

const origins = ['http://localhost:3000', 'http://localhost:5173', 'https://localhost:3000'];

describe('Connected sites', () => {
    it('distinguishes schemes and ports and moves only the exact current origin first', () => {
        const [first, second, third] = origins;
        expect(visibleOrigins(origins, '', third)).toEqual([third, first, second]);
        expect(origins[0]).toBe(first);
        expect(visibleOrigins(origins, '', 'https://localhost:5173')).toEqual(origins);
    });

    it('filters full keys without injecting the current site or dropping long suffixes', () => {
        const prefix = 'https://a-very-long-hostname-with-the-same-prefix.';
        const sites = [`${prefix}one.example`, `${prefix}two.example`];
        expect(visibleOrigins(sites, ' TWO.EXAMPLE ', sites[0])).toEqual([sites[1]]);
        expect(visibleOrigins(origins, ':5173')).toEqual([origins[1]]);
        expect(visibleOrigins(origins, 'unrelated', origins[0])).toEqual([]);
        expect(visibleOrigins([], '', origins[0])).toEqual([]);
    });

    it('follows focus and tab changes, ignoring stale queries and replies after cleanup', async () => {
        const query = browser.tabs.query as jest.Mock;
        const change = jest.fn();
        const flush = () =>
            new Promise((resolve) => {
                setTimeout(resolve, 0);
            });
        const finish = jest.fn<void, []>();
        query.mockReturnValueOnce(
            new Promise((resolve) => {
                finish.mockImplementation(() => resolve([{ url: origins[0] }]));
            })
        );
        const stop = watchCurrentOrigin(change);
        try {
            query.mockResolvedValueOnce([{ url: `${origins[1]}/game` }]);
            browser.tabs.onActivated.callListeners({ windowId: 1, tabId: 2 });
            await flush();
            finish();
            await flush();
            expect(change.mock.calls).toEqual([[origins[1]]]);
            query.mockRejectedValueOnce(new Error('Tab closed'));
            browser.windows.onFocusChanged.callListeners(2);
            await flush();
            expect(change).toHaveBeenLastCalledWith(undefined);
            query.mockResolvedValueOnce([{ url: origins[2] }]);
            browser.windows.onFocusChanged.callListeners(1);
        } finally {
            stop();
        }
        await flush();
        expect(change).toHaveBeenCalledTimes(2);
        expect(browser.tabs.onUpdated.hasListeners()).toBe(false);
        expect(browser.tabs.onActivated.hasListeners()).toBe(false);
        expect(browser.windows.onFocusChanged.hasListeners()).toBe(false);
    });
});
