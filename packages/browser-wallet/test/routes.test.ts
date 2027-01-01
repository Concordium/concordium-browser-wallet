import { relativeRoutes, RouteNode } from '../src/popup/popupX/constants/routes';

jest.mock('@popup/shell/i18n', () => ({ t: (key: string) => key }));

/** The back button removes `navBackSteps` segments from the address. Fewer than the page has leads to no page. */
function tooFewSteps(node: RouteNode, name: string): string[] {
    const { path, config, ...children } = node;
    const { navBackSteps = 1, hideBackArrow } = (config ?? {}) as { navBackSteps?: number; hideBackArrow?: boolean };
    const wrong = path && !hideBackArrow && navBackSteps < path.split('/').length ? [name] : [];
    return Object.entries(children).reduce(
        (found, [key, child]) => [...found, ...tooFewSteps(child as RouteNode, `${name}.${key}`)],
        wrong
    );
}

test.each(['home', 'settings'] as const)('back leaves every page under %s completely', (area) => {
    expect(tooFewSteps(relativeRoutes[area] as unknown as RouteNode, area)).toEqual([]);
});
