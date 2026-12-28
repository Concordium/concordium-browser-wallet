import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import SubmittedTransaction from '@popup/popupX/pages/SubmittedTransaction/SubmittedTransaction';

const mockWait = jest.fn();
const mockClient = { waitForTransactionFinalization: mockWait };
let mockHash = 'T';
jest.mock('jotai', () => ({ useAtomValue: () => mockClient }));
jest.mock('@popup/store/settings', () => ({}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router-dom', () => ({
    useParams: () => ({ transactionHash: mockHash }),
    useNavigate: jest.fn(),
    useLocation: () => ({}),
}));
jest.mock('@concordium/web-sdk', () => ({
    TransactionHash: { fromHexString: (hash: string) => hash },
    TransactionSummaryType: { AccountTransaction: 'account' },
    isRejectTransaction: (s: { rejected: boolean }) => s.rejected,
    isSuccessTransaction: (s: { success: boolean }) => s.success,
}));
jest.mock('@popup/popupX/constants/routes', () => ({}));
jest.mock('@popup/popupX/shared/utils/helpers', () => ({}));
jest.mock('@assets/svgX/arrow-right.svg', () => 'i');
jest.mock('@assets/svgX/check-circle.svg', () => 'i');
jest.mock('@assets/svgX/close.svg', () => 'i');
jest.mock('@popup/popupX/shared/Loader', () => ({ LoaderInline: () => <span>checking</span> }));
jest.mock('@popup/popupX/shared/Text', () => ({ Capture: 'span' }));
jest.mock('@popup/popupX/shared/Page', () =>
    Object.assign(({ children }: React.PropsWithChildren) => children, { Footer: 'footer' })
);
jest.mock('@popup/popupX/shared/Card', () => 'article');
jest.mock('@popup/popupX/shared/Button', () => ({
    Main: ({ label, onClick }: { label: string; onClick: () => void }) => (
        <button type="button" onClick={onClick}>
            {label}
        </button>
    ),
    IconText: () => null,
}));
const { act } = jest.requireActual<{
    act: (callback: () => void | Promise<void>) => void | Promise<void>;
}>('react-dom/test-utils');
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    root = createRoot(container);
    jest.clearAllMocks();
});
afterEach(() => {
    act(() => root.unmount());
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
const show = () =>
    act(async () => {
        root.render(<SubmittedTransaction />);
    });
const success = { summary: { success: true, type: 'account' } };
beforeEach(() => {
    mockHash = 'T';
    mockWait.mockReset();
});

it('presents a timeout as unknown and only checks the same hash again', async () => {
    mockWait.mockRejectedValueOnce(new Error('private error')).mockResolvedValueOnce(success);
    await show();
    expect(container.textContent).toContain('unknown');
    expect(container.textContent).not.toMatch(/private error|failure/);
    expect(container.querySelector('.submitted-tx__failed-icon')).toBeNull();
    await act(async () => {
        container.querySelector('button')?.click();
    });
    expect(mockWait.mock.calls).toEqual([
        ['T', 60000],
        ['T', 60000],
    ]);
    expect(container.textContent).toContain('success.label');
});
it('keeps an explicit rejection distinct from a missing summary', async () => {
    mockWait.mockResolvedValueOnce({ summary: { rejected: true } }).mockResolvedValueOnce({});
    await show();
    expect(container.textContent).toContain('failure.label');
    expect(container.querySelector('.submitted-tx__failed-icon')).not.toBeNull();
    mockHash = 'U';
    await show();
    expect(container.textContent).toContain('unknown');
    expect(container.querySelector('.submitted-tx__failed-icon')).toBeNull();
});
it('ignores a late response for a previous hash', async () => {
    const finish = jest.fn<void, []>();
    mockWait
        .mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish.mockImplementation(() => resolve({ summary: { rejected: true } }));
                })
        )
        .mockResolvedValueOnce(success);
    await show();
    mockHash = 'U';
    await show();
    await act(async () => {
        finish();
    });
    expect(container.textContent).toContain('success.label');
});
