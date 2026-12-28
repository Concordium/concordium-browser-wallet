import React from 'react';
import { useTranslation } from 'react-i18next';
import { useSetAtom } from 'jotai';
import { addToastAtom } from '@popup/state';
import { CopyAddress, GenericMessage } from '@popup/popupX/shared/Toast/Messages';

function useCopyWithFeedback() {
    const { t } = useTranslation('x', { keyPrefix: 'sharedX.messages' });
    const addToast = useSetAtom(addToastAtom);

    return async (text: string, success: React.ReactElement) => {
        try {
            await navigator.clipboard.writeText(text);
        } catch {
            // Clipboard content can include sensitive data. Never echo it or the platform error.
            addToast(<GenericMessage title={t('copyFailed')} />);
            return;
        }
        addToast(success);
    };
}

export function useCopyAddress() {
    const { t } = useTranslation('x', { keyPrefix: 'sharedX.messages' });
    const copy = useCopyWithFeedback();

    return (address: string) => copy(address, <CopyAddress address={address} message={t('addressCopied')} />);
}

export function useCopyToClipboard() {
    const { t } = useTranslation('x', { keyPrefix: 'sharedX.messages' });
    const copy = useCopyWithFeedback();

    return (text: string) => copy(text, <GenericMessage title={t('copied')} />);
}

export function useGenericToast() {
    const addToast = useSetAtom(addToastAtom);
    return (title: string, message?: string) => {
        addToast(<GenericMessage title={title} message={message} />);
    };
}
