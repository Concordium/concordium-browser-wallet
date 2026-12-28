import React, { useRef, useState } from 'react';
import Page from '@popup/popupX/shared/Page';
import { useTranslation } from 'react-i18next';
import { FileInput } from '@popup/popupX/shared/Form/FileInput';
import { FileInputValue } from '@popup/popupX/shared/Form/FileInput/FileInput';
import { useAtomValue } from 'jotai';
import { networkConfigurationAtom } from '@popup/store/settings';
import { getNet } from '@shared/utils/network-helpers';
import { web3IdCredentialLock } from '@shared/storage/update';
import {
    getGenesisHash,
    storedVerifiableCredentials,
    storedVerifiableCredentialSchemas,
    storedVerifiableCredentialMetadata,
    saveCredentialBackup,
} from '@shared/storage/access';
import { EncryptedData, VerifiableCredential } from '@shared/storage/types';
import { useHdWallet } from '@popup/shared/utils/account-helpers';
import { decrypt } from '@shared/utils/crypto';
import Web3IdCard from '@popup/popupX/shared/Web3IdCard';
import Text from '@popup/popupX/shared/Text';
import Button from '@popup/popupX/shared/Button';
import { useNavigate } from 'react-router-dom';
import { absoluteRoutes } from '@popup/popupX/constants/routes';
import { mergeBackups, parseBackup } from './importBackup';

export default function Web3IdImport() {
    const { t } = useTranslation('x', { keyPrefix: 'web3Id.import' });
    const [files, setFiles] = useState<FileInputValue>(null);
    const network = useAtomValue(networkConfigurationAtom);
    const [imported, setImported] = useState<VerifiableCredential[]>();
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    const wallet = useHdWallet();
    const [error, setError] = useState<string>();
    const nav = useNavigate();

    if (!wallet) return null;

    const handleImport = async (imports: FileInputValue) => {
        if (running.current) return;
        setError(undefined);
        setFiles(imports);
        if (!imports?.length) return;
        running.current = true;
        setBusy(true);
        try {
            const key = wallet.getVerifiableCredentialBackupEncryptionKey().toString('hex');
            const backups: ReturnType<typeof parseBackup>[] = [];
            // Read all dropped files before writing anything. FileList can change with the input.
            for (const file of Array.from(imports)) {
                const encrypted: EncryptedData = JSON.parse(await file.text());
                backups.push(parseBackup(await decrypt(encrypted, key), getNet(network).toLowerCase()));
            }
            const { genesisHash } = network;
            const added = await navigator.locks.request(web3IdCredentialLock, async () => {
                if ((await getGenesisHash()) !== genesisHash) throw Error('Network changed');
                const [verifiableCredentials = [], schemas = {}, metadata = {}] = await Promise.all([
                    storedVerifiableCredentials.get(genesisHash),
                    storedVerifiableCredentialSchemas.get(),
                    storedVerifiableCredentialMetadata.get(),
                ]);
                return mergeBackups({ verifiableCredentials, schemas, metadata }, backups, (value) =>
                    saveCredentialBackup(genesisHash, value)
                );
            });
            setImported(added);
        } catch {
            setFiles(null);
            setError(t('error'));
        } finally {
            running.current = false;
            setBusy(false);
        }
    };

    if (imported !== undefined) {
        return (
            <Page className="web3-id-x import">
                <Page.Top heading={t('success')} />
                <Page.Main>
                    {imported.length === 0 && <Text.Capture>{t('noCreds')}</Text.Capture>}
                    {imported.map((cred) => (
                        <Web3IdCard key={cred.id} credential={cred} />
                    ))}
                </Page.Main>
                <Page.Footer>
                    <Button.Main
                        className="m-t-10"
                        label={t('buttonDone')}
                        onClick={() => nav(absoluteRoutes.settings.web3Id.path)}
                    />
                </Page.Footer>
            </Page>
        );
    }

    return (
        <Page className="web3-id-x import">
            <Page.Top heading={t('importWeb3Id')} />
            <Page.Main>
                <FileInput
                    multiple
                    disabled={busy}
                    className="flex-child-fill"
                    value={files}
                    onChange={handleImport}
                    valid={error === undefined}
                    error={error}
                    placeholder={busy ? t('importing') : t('dragAndDropFile')}
                />
            </Page.Main>
        </Page>
    );
}
