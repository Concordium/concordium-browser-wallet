import { webcrypto } from 'crypto';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, Root } from 'react-dom/client';
import PasswordProtect from '@popup/popupX/shared/PasswordProtect/PasswordProtect';
import { encrypt } from '@shared/utils/crypto';

const mockSession = jest.fn().mockResolvedValue(undefined);
const mockSeed: { value?: unknown } = {};
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('jotai', () => ({ useAtomValue: () => mockSeed }));
jest.mock('@popup/store/settings', () => ({}));
// Chrome stopped the background: the session has no passcode.
jest.mock('@popup/shared/utils/background-storage-helpers', () => ({
    MemoryStoreKeys: { Passcode: 'passcode' },
    useSetMemoryStore: () => mockSession,
    useMemoryStoreValue: () => ({ loading: false, value: '' }),
}));
jest.mock('@popup/popupX/shared/Page', () => {
    function Part({ children }: { children: React.ReactNode }) {
        return children;
    }
    return Object.assign(Part, { Top: () => null, Main: Part, Footer: Part });
});
jest.mock('@popup/popupX/shared/Text', () => ({ MainRegular: () => null }));
jest.mock('@popup/popupX/shared/Button', () => ({ Main: () => null }));
let mockSubmit: (values: { currentPasscode: string }) => Promise<void>;
const mockError = jest.fn();
jest.mock('@popup/popupX/shared/Form/Password', () => 'input');
jest.mock('@popup/popupX/shared/Form/Form', () => {
    function MockForm({ onSubmit }: { onSubmit: typeof mockSubmit }) {
        mockSubmit = onSubmit;
        return null;
    }
    return MockForm;
});
jest.mock('@popup/shared/Form', () => ({ useForm: () => ({ setError: mockError, formState: {} }) }));

Object.defineProperty(globalThis, 'crypto', { value: webcrypto });

let root: Root;
const confirmed = jest.fn();
beforeEach(async () => {
    jest.clearAllMocks();
    mockSeed.value = await encrypt('some seed phrase', 'right-pass');
    root = createRoot(document.createElement('div'));
    const config = { headingText: '', pageInfoText: '', submitText: '' };
    flushSync(() => root.render(<PasswordProtect setPasswordConfirmed={confirmed} config={config} />));
});
afterEach(() => flushSync(() => root.unmount()));

test('the right passcode works after Chrome stopped the background, and unlocks the session again', async () => {
    await mockSubmit({ currentPasscode: 'right-pass' });
    expect(mockSession).toHaveBeenCalledWith('right-pass');
    expect(confirmed).toHaveBeenCalledWith(true);
    expect(mockError).not.toHaveBeenCalled();
});

test('a wrong passcode is refused', async () => {
    await mockSubmit({ currentPasscode: 'wrong-pass' });
    expect(mockError).toHaveBeenCalledWith('currentPasscode', { message: 'incorrectPasscode' });
    expect(mockSession).not.toHaveBeenCalled();
    expect(confirmed).not.toHaveBeenCalled();
});
