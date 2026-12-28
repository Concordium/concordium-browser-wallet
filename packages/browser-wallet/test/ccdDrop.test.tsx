import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { getCcdDrop } from '@popup/shared/utils/wallet-proxy';
import useCcdDrop from '@popup/popupX/pages/TransactionLog/useCcdDrop';

jest.mock('@popup/shared/utils/wallet-proxy', () => ({ getCcdDrop: jest.fn() }));
const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');
let root: Root;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    root = createRoot(document.createElement('div'));
    jest.clearAllMocks();
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
const faucet = getCcdDrop as jest.Mock;
const add = jest.fn();
const failed = jest.fn();
let drop: ReturnType<typeof useCcdDrop>;
function History() {
    drop = useCcdDrop('A', add, failed);
    return null;
}
beforeEach(() => {
    faucet.mockReset().mockResolvedValue({ transactionHash: 'T' });
    add.mockReset().mockResolvedValue(undefined);
    act(() => root.render(<History />));
});
it('restores the button on failure and handles just one retry', async () => {
    faucet.mockRejectedValueOnce(new Error('offline'));
    await act(() => drop.request());
    expect(failed).toHaveBeenCalledTimes(1);
    expect(drop.disabled).toBe(false);
    expect(add).not.toHaveBeenCalled();
    await act(async () => {
        await Promise.all([drop.request(), drop.request()]);
    });
    expect(faucet).toHaveBeenCalledTimes(2);
    expect(faucet).toHaveBeenCalledWith('A');
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith({ transactionHash: 'T' });
    expect(drop.disabled).toBe(true);
});
it('retries a failed pending-list write without making another faucet request', async () => {
    add.mockRejectedValueOnce(new Error('unavailable'));
    await act(() => drop.request());
    expect(drop.disabled).toBe(false);
    await act(() => drop.request());
    expect(faucet).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledTimes(2);
});
it('ignores results after the account or network view is replaced', async () => {
    const finish = jest.fn<void, []>();
    faucet.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finish.mockImplementation(() => resolve({ transactionHash: 'T' }));
            })
    );
    let result: Promise<void> | undefined;
    act(() => {
        result = drop.request();
    });
    act(() => root.render(<History key="new-account" />));
    finish();
    await result;
    expect(add).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(drop.disabled).toBe(false);
});
