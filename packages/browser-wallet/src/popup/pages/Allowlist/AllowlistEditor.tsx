import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Button from '@popup/shared/Button/Button';
import { storedAllowlistAtom } from '@popup/store/account';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import Modal from '@popup/shared/Modal/Modal';
import ButtonGroup from '@popup/shared/ButtonGroup';
import TrashcanIcon from '@assets/svg/trashcan.svg';
import { networkConfigurationAtom } from '@popup/store/settings';
import AllowlistEntryView, { AllowlistMode } from './AllowlistEntryView';
import { handleAllowlistEntryUpdate } from './util';

function LoadingAllowlistEditor() {
    return <div className="allow-list-editor" />;
}

export default function AllowlistEditor() {
    const nav = useNavigate();
    const { t } = useTranslation('allowlist', { keyPrefix: 'editor' });
    const [showPrompt, setShowPrompt] = useState(false);
    const { serviceName } = useParams<{ serviceName: string }>();
    const allowListLoading = useAtomValue(storedAllowlistAtom);
    const { genesisHash } = useAtomValue(networkConfigurationAtom);
    const [failed, setFailed] = useState(false);
    const { t: switchText } = useTranslation('x', { keyPrefix: 'header.accountSelector' });

    if (!serviceName) {
        throw new Error('Invalid URL - the service name should be part of the URL.');
    }

    const decodedServiceName = decodeURIComponent(serviceName);

    if (allowListLoading.loading) {
        return <LoadingAllowlistEditor />;
    }

    const expected = allowListLoading.value[decodedServiceName];
    if (!expected || failed) return <p role="alert">{switchText('failed')}</p>;
    const save = (accounts?: string[]) =>
        handleAllowlistEntryUpdate(decodedServiceName, genesisHash, expected, accounts);

    const trigger = (
        <Button clear className="allow-list-editor__remove-button">
            <h3>{t('removeButton')}</h3>
            <TrashcanIcon className="allow-list-editor__remove-button__icon" />
        </Button>
    );

    return (
        <div className="allow-list-editor">
            <AllowlistEntryView
                key={JSON.stringify([genesisHash, expected])}
                initialSelectedAccounts={expected}
                mode={AllowlistMode.Modify}
                onChange={(accounts) => save(accounts).catch(() => setFailed(true))}
            />
            <div className="flex p-b-10 m-t-auto">
                <Modal
                    trigger={trigger}
                    open={showPrompt}
                    onOpen={() => setShowPrompt(true)}
                    onClose={() => setShowPrompt(false)}
                    disableClose
                >
                    <h3 className="m-t-0">{t('modal.header')}</h3>
                    <p className="m-b-20">{t('modal.description')}</p>
                    <ButtonGroup>
                        <Button faded onClick={() => setShowPrompt(false)}>
                            {t('modal.keep')}
                        </Button>
                        <Button
                            danger
                            onClick={() =>
                                save().then(
                                    () => nav(-1),
                                    () => setFailed(true)
                                )
                            }
                        >
                            {t('modal.remove')}
                        </Button>
                    </ButtonGroup>
                </Modal>
            </div>
        </div>
    );
}
