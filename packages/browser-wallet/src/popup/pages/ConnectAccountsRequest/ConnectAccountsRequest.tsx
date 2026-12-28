import { fullscreenPromptContext } from '@popup/page-layouts/FullscreenPromptLayout';
import { storedAllowlistAtom } from '@popup/store/account';
import { useAtomValue } from 'jotai';
import React, { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';
import ExternalRequestLayout from '@popup/page-layouts/ExternalRequestLayout';
import Button from '@popup/shared/Button';
import { displayUrl } from '@popup/shared/utils/string-helpers';
import { MemoryStoreKeys, useMemoryStoreValue } from '@popup/shared/utils/background-storage-helpers';
import { absoluteRoutes } from '@popup/constants/routes';
import { networkConfigurationAtom } from '@popup/store/settings';
import AllowlistEntryView, { AllowlistMode } from '../Allowlist/AllowlistEntryView';
import { handleAllowlistEntryUpdate } from '../Allowlist/util';

type Props = {
    onAllow(accountAdresses: string[]): void;
    onReject(): void;
};

function LoadingConnectAccountsRequest() {
    return <ExternalRequestLayout className="p-10" />;
}

export default function ConnectAccountsRequest({ onAllow, onReject }: Props) {
    const { state } = useLocation();
    const { t } = useTranslation('connectAccountsRequest');
    const { onClose, withClose } = useContext(fullscreenPromptContext);
    const [accountsToAdd, setAccountsToAdd] = useState<string[]>([]);
    const [connectButtonDisabled, setConnectButtonDisabled] = useState<boolean>(false);
    const allowListLoading = useAtomValue(storedAllowlistAtom);
    const { genesisHash } = useAtomValue(networkConfigurationAtom);
    const passcode = useMemoryStoreValue(MemoryStoreKeys.Passcode);

    useEffect(() => onClose(onReject), [onClose, onReject]);

    if (allowListLoading.loading || passcode.loading) {
        return <LoadingConnectAccountsRequest />;
    }

    // The wallet is locked, so prompt the user to unlock the wallet before connecting.
    if (!passcode.value) {
        return (
            <Navigate
                to={absoluteRoutes.login.path}
                state={{ to: absoluteRoutes.prompt.connectAccountsRequest.path, toState: state }}
            />
        );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { url } = (state as any).payload;
    const urlDisplay = displayUrl(url);

    return (
        <ExternalRequestLayout className="p-10">
            <div className="h-full flex-column align-center">
                <header className="text-center">
                    <h3 className="m-v-5">{t('header', { url: urlDisplay })}</h3>
                </header>
                <AllowlistEntryView
                    initialSelectedAccounts={[]}
                    mode={AllowlistMode.Add}
                    onChange={(selectedAccounts) => setAccountsToAdd(selectedAccounts)}
                />
                <div className="flex p-b-10 m-t-auto">
                    <Button width="narrow" className="m-r-10" onClick={withClose(onReject)}>
                        {t('actions.cancel')}
                    </Button>
                    <Button
                        width="narrow"
                        disabled={connectButtonDisabled}
                        onClick={() => {
                            setConnectButtonDisabled(true);
                            handleAllowlistEntryUpdate(
                                new URL(url).origin,
                                genesisHash,
                                allowListLoading.value[new URL(url).origin],
                                accountsToAdd
                            ).then(
                                withClose(() => {
                                    onAllow(accountsToAdd);
                                }),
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
