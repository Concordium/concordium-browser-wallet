import { absoluteRoutes } from '@popup/constants/routes';
import { fullscreenPromptContext } from '@popup/page-layouts/FullscreenPromptLayout';
import { selectedCredentialAtom, storedAllowlistAtom } from '@popup/store/account';
import { useAtomValue } from 'jotai';
import React, { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';
import { MemoryStoreKeys, useMemoryStoreValue } from '@popup/shared/utils/background-storage-helpers';
import ExternalRequestLayout from '@popup/page-layouts/ExternalRequestLayout';
import Button from '@popup/shared/Button';
import { displayUrl } from '@popup/shared/utils/string-helpers';
import { displayNameOrSplitAddress } from '@popup/shared/utils/account-helpers';
import { networkConfigurationAtom } from '@popup/store/settings';
import { handleAllowlistEntryUpdate } from '../Allowlist/util';

type Props = {
    onAllow(): void;
    onReject(): void;
};

export default function ConnectionRequest({ onAllow, onReject }: Props) {
    const { state } = useLocation();
    const { t } = useTranslation('connectionRequest');
    const { onClose, withClose } = useContext(fullscreenPromptContext);
    const selectedAccount = useAtomValue(selectedCredentialAtom);
    const allowlistLoading = useAtomValue(storedAllowlistAtom);
    const { genesisHash } = useAtomValue(networkConfigurationAtom);
    const passcode = useMemoryStoreValue(MemoryStoreKeys.Passcode);
    const [connectButtonDisabled, setConnectButtonDisabled] = useState<boolean>(false);

    useEffect(() => onClose(onReject), [onClose, onReject]);

    if (!selectedAccount || allowlistLoading.loading || passcode.loading) {
        return null;
    }

    // The wallet is locked, so prompt the user to unlock the wallet before connecting.
    if (!passcode.value) {
        return (
            <Navigate
                to={absoluteRoutes.login.path}
                state={{ to: absoluteRoutes.prompt.connectionRequest.path, toState: state }}
            />
        );
    }

    async function connectAccount(account: string, url: string) {
        const existing = allowlistLoading.value[url];
        const accounts = Array.from(new Set([...(existing ?? []), account]));
        await handleAllowlistEntryUpdate(url, genesisHash, existing, accounts);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { url } = (state as any).payload;
    const urlDisplay = displayUrl(url);

    return (
        <ExternalRequestLayout className="p-10">
            <div className="account-page__connection-box connection-request__connection-box">{t('waiting')}</div>
            <div className="h-full flex-column align-center">
                <header className="m-v-20">
                    <h1>{t('title', { dApp: urlDisplay, account: displayNameOrSplitAddress(selectedAccount) })}</h1>
                </header>
                <p className="connection-request__description">{t('descriptionP1', { dApp: urlDisplay })}</p>
                <p className="connection-request__description">{t('descriptionP2')}</p>
                <div className="flex p-b-10  m-t-auto">
                    <Button width="narrow" className="m-r-10" onClick={withClose(onReject)}>
                        {t('actions.cancel')}
                    </Button>
                    <Button
                        width="narrow"
                        disabled={connectButtonDisabled}
                        onClick={() => {
                            setConnectButtonDisabled(true);
                            connectAccount(selectedAccount.address, new URL(url).origin).then(
                                withClose(onAllow),
                                withClose(onReject)
                            );
                        }}
                    >
                        {t('actions.connect')}
                    </Button>
                </div>
            </div>
        </ExternalRequestLayout>
    );
}
