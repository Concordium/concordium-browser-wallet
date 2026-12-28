import React, { ChangeEvent, useState } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { credentialsAtom } from '@popup/store/account';
import { CreationStatus } from '@shared/storage/types';
import { displayNameAndSplitAddress } from '@popup/shared/utils/account-helpers';
import Button from '@popup/popupX/shared/Button';

import type { UseFormReturn } from 'react-hook-form';
import type { AmountReceiveForm } from '@popup/popupX/shared/Form/TokenAmount';

type Props = { sender: string; form: Pick<UseFormReturn<AmountReceiveForm>, 'setValue'> };

// Fill the normal receiver field so manual input and wallet accounts use identical validation.
// Selecting a recipient must never change the active account or the site's permissions.
export default function AccountRecipient({ sender, form }: Props) {
    const { t } = useTranslation('x', { keyPrefix: 'sendFunds' });
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const credentials = useAtomValue(credentialsAtom);
    const accounts = credentials.filter(
        (c) => c.status === CreationStatus.Confirmed && c.address && c.address !== sender
    );
    if (!accounts.length) return null;
    const query = search.trim().toLowerCase();
    const matches = accounts.filter(
        (c) => c.address.toLowerCase().includes(query) || c.credName?.toLowerCase().includes(query)
    );
    const close = () => {
        setSearch('');
        setOpen(false);
    };
    const choose = (address: string) => {
        form.setValue('receiver', address, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
        close();
    };
    return (
        <div className="m-t-10">
            <Button.Secondary
                type="button"
                label={open ? t('closeAccounts') : t('myAccounts')}
                onClick={() => (open ? close() : setOpen(true))}
            />
            {open && (
                <div role="group" aria-label={t('myAccounts')}>
                    <input
                        autoFocus
                        type="search"
                        className="token-amount_field"
                        placeholder={t('searchAccounts')}
                        aria-label={t('searchAccounts')}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault();
                            if (e.key === 'Escape') {
                                e.preventDefault();
                                close();
                            }
                        }}
                        value={search}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
                    />
                    <div style={{ maxHeight: '10rem', overflowY: 'auto' }}>
                        {matches.map((account) => (
                            <Button.Base
                                type="button"
                                key={account.address}
                                className="m-t-10"
                                style={{ display: 'block', width: '100%', overflowWrap: 'anywhere' }}
                                title={account.address}
                                onClick={() => choose(account.address)}
                            >
                                {displayNameAndSplitAddress(account)}
                            </Button.Base>
                        ))}
                        {!matches.length && <p role="status">{t('noAccounts')}</p>}
                    </div>
                </div>
            )}
        </div>
    );
}
