import { useCopyAddress, useCopyToClipboard } from '@popup/popupX/shared/utils/hooks';

const mockToast = jest.fn();
jest.mock('jotai', () => ({ useSetAtom: () => mockToast }));
jest.mock('@popup/state', () => ({ addToastAtom: {} }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@popup/popupX/shared/Toast/Messages', () => ({ CopyAddress: 'address', GenericMessage: 'span' }));

const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const writeText = jest.fn();
beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
});

describe.each([
    { kind: 'address', getCopy: useCopyAddress, success: { message: 'addressCopied', address: 'sample' } },
    { kind: 'text', getCopy: useCopyToClipboard, success: { title: 'copied' } },
])('$kind clipboard feedback', ({ getCopy, success }) => {
    it('confirms only after the write succeeds', async () => {
        const finish = jest.fn<void, []>();
        writeText.mockReturnValueOnce(
            new Promise<void>((resolve) => {
                finish.mockImplementation(resolve);
            })
        );
        const copying = getCopy()('sample');
        expect(writeText).toHaveBeenCalledWith('sample');
        expect(mockToast).not.toHaveBeenCalled();
        finish();
        await copying;
        expect(mockToast).toHaveBeenCalledTimes(1);
        expect(mockToast.mock.calls[0][0].props).toEqual(success);
    });

    it('reports a denied write without disclosing the value or exception', async () => {
        writeText.mockRejectedValueOnce(new Error('private error'));
        await getCopy()('private content');
        expect(mockToast).toHaveBeenCalledTimes(1);
        expect(mockToast.mock.calls[0][0].props).toEqual({ title: 'copyFailed' });
    });

    it('reports unavailable clipboard access', async () => {
        Reflect.deleteProperty(navigator, 'clipboard');
        await getCopy()('sample');
        expect(mockToast).toHaveBeenCalledTimes(1);
        expect(mockToast.mock.calls[0][0].props).toEqual({ title: 'copyFailed' });
    });
});
