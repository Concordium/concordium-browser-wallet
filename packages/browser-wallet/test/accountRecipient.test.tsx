import React from 'react';
import { createRoot } from 'react-dom/client';
import { CreationStatus } from '@shared/storage/types';
import AccountRecipient from '@popup/popupX/pages/SendFunds/AccountRecipient';

const { act } = jest.requireActual<{ act: (cb: () => void | Promise<void>) => void }>('react-dom/test-utils');
let mockCredentials: { address: string; credName: string; status: CreationStatus }[];
jest.mock('jotai', () => ({ useAtomValue: () => mockCredentials }));
jest.mock('@popup/store/account', () => ({}));
jest.mock('@popup/shared/utils/account-helpers', () => ({
    displayNameAndSplitAddress: (c: { address: string; credName: string }) => [c.credName, c.address].join(' '),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('@popup/popupX/shared/Button', () => ({ Base: 'button', Secondary: 'button' }));

const form = { setValue: jest.fn() };
let element: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = () => act(() => root.render(<AccountRecipient sender="A" form={form} />));
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mockCredentials = [
        { address: 'A', credName: 'From', status: CreationStatus.Confirmed },
        { address: 'BB23', credName: 'Savings', status: CreationStatus.Confirmed },
        { address: 'CC45', credName: '', status: CreationStatus.Confirmed },
        { address: 'D', credName: 'Creating', status: CreationStatus.Pending },
        { address: 'E', credName: 'Rejected', status: CreationStatus.Rejected },
    ];
    element = document.createElement('div');
    root = createRoot(element);
    form.setValue.mockClear();
    render();
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
const open = () => act(() => element.querySelector('button')!.click());
it('only offers confirmed accounts other than the sender', () => {
    open();
    expect(Array.from(element.querySelectorAll('button[title]'), (b) => b.getAttribute('title'))).toEqual([
        'BB23',
        'CC45',
    ]);
    expect(form.setValue).not.toHaveBeenCalled();
});
it.each([
    ['savINgs', 'BB23'],
    [' cc45 ', 'CC45'],
])('filters on %s and fills the validated receiver field', (query, address) => {
    open();
    const input = element.querySelector('input')!;
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, query);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const options = element.querySelectorAll<HTMLButtonElement>('button[title]');
    expect(options).toHaveLength(1);
    act(() => options[0].click());
    expect(form.setValue).toHaveBeenCalledWith('receiver', address, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
    });
    expect(element.querySelector('input')).toBeNull();
});
it('preserves a manually entered address on cancel and hides when no other accounts remain', () => {
    open();
    open();
    expect(form.setValue).not.toHaveBeenCalled();
    mockCredentials = mockCredentials.slice(0, 1);
    render();
    expect(element.children).toHaveLength(0);
});
