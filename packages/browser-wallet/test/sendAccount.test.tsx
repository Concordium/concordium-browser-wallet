import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import type { AccountAddress, CcdAmount } from '@concordium/web-sdk';
import SendFundsConfirm from '@popup/popupX/pages/SendFunds/Confirm';
import { useTokenMetadata } from '@popup/popupX/pages/SendFunds/util';

const mockCredential = jest.fn();
const mockSubmit = jest.fn();
const mockAccountInfo = jest.fn();
jest.mock('@popup/shared/utils/account-helpers', () => ({
    useCredential: (address: string) => mockCredential(address),
    useSelectedCredential: () => ({ address: 'B' }),
    displayNameAndSplitAddress: (credential?: { address: string }) => credential?.address,
    displaySplitAddress: (address: string) => address,
}));
jest.mock('@popup/shared/utils/transaction-helpers', () => ({
    useTransactionSubmit: (sender: unknown) => mockSubmit(sender),
}));
jest.mock('@popup/shared/AccountInfoListenerContext/AccountInfoListenerContext', () => ({
    accountInfoFamily: (address: string) => mockAccountInfo(address),
}));
jest.mock('@popup/popupX/shared/Form/TokenAmount/util', () => ({
    useTokenInfo: () => ({ loading: false, value: [] }),
}));
jest.mock('@popup/popupX/shared/utils/helpers', () => ({
    formatCcdAmount: () => '0.01',
    cborDecode: (value: string) => ({ denyList: value === 'denied' }),
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-router-dom', () => ({ useNavigate: jest.fn() }));
jest.mock('@concordium/web-sdk', () => ({
    AccountAddress: { fromBase58: (address: string) => ({ address }) },
    AccountTransactionType: { Transfer: 1 },
}));
jest.mock('@concordium/web-sdk/plt', () => ({}));
jest.mock('@popup/store/settings', () => ({}));
jest.mock('@popup/popupX/constants/routes', () => ({}));
jest.mock('@shared/constants/token-metadata', () => ({ CCD_METADATA: { name: 'CCD' } }));
jest.mock('@shared/utils/log-helpers', () => ({}));
jest.mock('jotai', () => ({ useAtomValue: (value: unknown) => value }));
jest.mock('wallet-common-helpers', () => ({ useAsyncMemo: () => ({}) }));
jest.mock('@assets/svgX/arrow-right.svg', () => () => null);
jest.mock('@assets/svgX/note.svg', () => () => null);
jest.mock('@popup/popupX/shared/Text', () => ({ MainMedium: 'label', HeadingLarge: 'h2', Capture: 'span' }));
jest.mock('@popup/popupX/shared/Page', () =>
    Object.assign(({ children }: React.PropsWithChildren) => children, { Top: () => null, Footer: 'footer' })
);
jest.mock('@popup/popupX/shared/Card', () => 'article');
jest.mock('@popup/popupX/shared/Button', () => ({ Main: 'button' }));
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
const sender = { address: 'A' } as AccountAddress.Type;
function renderConfirmation() {
    act(() =>
        root.render(
            <SendFundsConfirm
                sender={sender}
                fee={{ microCcdAmount: 1n } as CcdAmount.Type}
                values={{ token: { tokenType: 'ccd' }, amount: '1.50', receiver: 'C' }}
            />
        )
    );
}

it('shows and submits from the route account even when B is selected', () => {
    mockCredential.mockReturnValue(sender);
    renderConfirmation();
    expect(container.querySelector('label')?.textContent).toBe('A');
    expect(mockSubmit).toHaveBeenCalledWith(sender);
    expect(container.querySelector('button')?.disabled).toBe(false);
});

it('disables submission if the sender credential disappears instead of falling back to B', () => {
    mockCredential.mockReturnValue(undefined);
    renderConfirmation();
    expect(container.querySelector('button')?.disabled).toBe(true);
});

it('uses the sender PLT precision and restrictions and waits for missing state', () => {
    const token = { tokenType: 'plt' as const, tokenSymbol: 'X' };
    mockAccountInfo.mockReturnValueOnce(undefined).mockReturnValueOnce({
        accountTokens: [{ id: 'X', state: { balance: { decimals: 3 }, moduleState: 'denied' } }],
    });
    expect(useTokenMetadata(token, sender)).toBeUndefined();
    expect(useTokenMetadata(token, sender)).toEqual({ decimals: 3, moduleState: { denyList: true } });
    expect(mockAccountInfo).toHaveBeenCalledWith('A');
});
