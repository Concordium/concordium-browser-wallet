import React from 'react';
import { createRoot } from 'react-dom/client';
import type { ConcordiumGRPCClient } from '@concordium/web-sdk';
import useRegistryQuery from '@popup/popupX/shared/utils/useRegistryQuery';

const { act } = jest.requireActual<{ act: (cb: () => void | Promise<void>) => void | Promise<void> }>(
    'react-dom/test-utils'
);
const a = {} as ConcordiumGRPCClient;
const b = {} as ConcordiumGRPCClient;
const load = jest.fn<Promise<string | undefined>, [ConcordiumGRPCClient, string]>();
function View({ id, client, attempt }: { id?: string; client: ConcordiumGRPCClient; attempt: number }) {
    const result = useRegistryQuery(client, id, load, attempt);
    return <span>{result?.failed ? 'unavailable' : result?.value ?? 'loading'}</span>;
}
let element: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    load.mockReset();
    element = document.createElement('div');
    root = createRoot(element);
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
const show = async (client: ConcordiumGRPCClient, id?: string, attempt = 0) => {
    await act(async () => {
        root.render(<View client={client} id={id} attempt={attempt} />);
    });
};
it.each([true, false])('ignores late active status after switching network or credential (%s)', async (network) => {
    let reply!: (v: string) => void;
    load.mockReturnValueOnce(
        new Promise((resolve) => {
            reply = resolve;
        })
    ).mockResolvedValueOnce('revoked');
    await show(a, '1');
    await show(network ? b : a, network ? '1' : '2');
    await act(async () => {
        reply('active');
    });
    expect(element.textContent).toBe('revoked');
});
it('clears old status while loading another credential and when removed', async () => {
    load.mockResolvedValueOnce('active').mockReturnValueOnce(new Promise(() => {}));
    await show(a, '1');
    expect(element.textContent).toBe('active');
    await show(b, '1');
    expect(element.textContent).toBe('loading');
    await show(a);
    expect(element.textContent).toBe('loading');
    expect(load).toHaveBeenCalledTimes(2);
});
it('shows a failed lookup separately from a real pending status and allows retry', async () => {
    load.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce('pending');
    await show(a, '1');
    expect(element.textContent).toBe('unavailable');
    await show(a, '1', 1);
    expect(element.textContent).toBe('pending');
});
it('does not reuse an entry when the registry has no result', async () => {
    load.mockResolvedValueOnce(undefined);
    await show(a, '1');
    expect(element.textContent).toBe('unavailable');
});
