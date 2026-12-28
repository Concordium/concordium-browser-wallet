import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import useTokenWrite from '@popup/popupX/pages/ManageTokens/useTokenWrite';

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
const success = jest.fn();
const failure = jest.fn();
let write: ReturnType<typeof useTokenWrite>;

function Editor({ account }: { account: string }) {
    write = useTokenWrite(account, failure);
    return null;
}

it('waits for persistence before reporting success or leaving the editor and ignores double clicks', async () => {
    act(() => root.render(<Editor account="A" />));
    const finish = jest.fn<void, []>();
    const save = jest.fn(
        () =>
            new Promise<void>((resolve) => {
                finish.mockImplementation(() => resolve());
            })
    );
    const result = write('save', save, success);
    await write('save', save, success);
    expect(save).toHaveBeenCalledTimes(1);
    expect(success).not.toHaveBeenCalled();
    finish();
    await result;
    expect(success).toHaveBeenCalledTimes(1);
    expect(failure).not.toHaveBeenCalled();
});

it.each(['save', 'hide'])('reports a failed %s once, without a success toast, then allows retry', async (key) => {
    act(() => root.render(<Editor account="A" />));
    await write(
        key,
        async () => {
            throw new Error('unavailable');
        },
        success
    );
    expect(failure).toHaveBeenCalledTimes(1);
    expect(success).not.toHaveBeenCalled();
    await write(key, async () => undefined, success);
    expect(success).toHaveBeenCalledTimes(1);
});

it('does not navigate away from a different account after a late write', async () => {
    act(() => root.render(<Editor account="A" />));
    const pending = write('save', async () => undefined, success);
    act(() => root.render(<Editor account="B" />));
    await pending;
    expect(success).not.toHaveBeenCalled();
});
