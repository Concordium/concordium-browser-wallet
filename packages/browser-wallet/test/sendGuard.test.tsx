import React from 'react';
import { createRoot } from 'react-dom/client';
import useSendGuard from '@popup/popupX/pages/SendFunds/useSendGuard';

const { act } = jest.requireActual<{ act: (cb: () => void | Promise<void>) => void | Promise<void> }>(
    'react-dom/test-utils'
);
const busy = jest.fn();
let guard: ReturnType<typeof useSendGuard>;
function Confirmation() {
    guard = useSendGuard(busy);
    return (
        <button type="button" disabled={guard.disabled}>
            {guard.status}
        </button>
    );
}
const mount = () => createRoot(document.createElement('div'));
let root: ReturnType<typeof mount>;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    busy.mockClear();
    root = mount();
    act(() => root.render(<Confirmation />));
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
it('accepts one click even before the disabled button renders and stays locked on success', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((r) => {
        finish = r;
    });
    const submit = jest.fn(() => pending);
    const send = () => guard.run(submit, () => false);
    act(() => {
        send();
        send();
    });
    expect(guard.status).toBe('sending');
    expect(guard.disabled).toBe(true);
    expect(busy).toHaveBeenCalledWith(true);
    await act(async () => {
        finish();
        await pending;
        await send();
    });
    expect(submit).toHaveBeenCalledTimes(1);
});
it('allows a deliberate retry after insufficient funds without automatically retrying', async () => {
    const submit = jest.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(undefined);
    await act(() => guard.run(submit, () => true));
    expect(guard.disabled).toBe(false);
    expect(guard.status).toBe('insufficientFunds');
    expect(busy).toHaveBeenLastCalledWith(false);
    expect(submit).toHaveBeenCalledTimes(1);
    await act(() => guard.run(submit, () => false));
    expect(submit).toHaveBeenCalledTimes(2);
});
it('keeps resubmission disabled after an ambiguous network error but lets the user leave', async () => {
    const submit = jest.fn().mockRejectedValue(new Error());
    await act(() => guard.run(submit, () => false));
    expect(guard.status).toBe('unconfirmed');
    expect(guard.disabled).toBe(true);
    expect(busy).toHaveBeenLastCalledWith(false);
    await act(() => guard.run(submit, () => false));
    expect(submit).toHaveBeenCalledTimes(1);
});
