import React, { ChangeEvent, useMemo, useState } from 'react';
import CarretRight from '@assets/svgX/caret-right.svg';
import ArrowsUpDown from '@assets/svgX/arrows-down-up.svg';
import Percent from '@assets/svgX/percent.svg';
import Copy from '@assets/svgX/copy.svg';
import ConcordiumLogo from '@assets/svgX/concordium-logo.svg';
import { Search } from '@popup/popupX/shared/Form/Search';
import Button from '@popup/popupX/shared/Button';
import { useAtomValue } from 'jotai';
import { generatePath, useNavigate } from 'react-router-dom';
import { absoluteRoutes } from '@popup/popupX/constants/routes';
import { useAccountSwitch } from '@popup/shared/SiteAccountSwitch';
import { resolveSiteAccount } from '@shared/siteAccounts';
import { credentialsAtomWithLoading, selectedAccountAtom, siteAccountsAtom } from '@popup/store/account';
import { displayNameOrSplitAddress } from '@popup/shared/utils/account-helpers';
import { useAccountInfo } from '@popup/shared/AccountInfoListenerContext';
import { getPublicAccountAmounts, microCcdToCcd } from 'wallet-common-helpers';
import { WalletCredential } from '@shared/storage/types';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import Text from '@popup/popupX/shared/Text';
import { AccountInfoType } from '@concordium/web-sdk';
import { useCopyAddress } from '@popup/popupX/shared/utils/hooks';
import { useSuspendedStatus } from '@popup/popupX/shared/utils/pool-status-helpers';

function shortNumber(number: number | string): string {
    return number.toLocaleString('en-US', {
        maximumFractionDigits: 1,
        notation: 'compact',
        compactDisplay: 'short',
    });
}

function CcdBalance({ credential }: { credential: WalletCredential }) {
    const accountInfo = useAccountInfo(credential);
    const { total, atDisposal } = getPublicAccountAmounts(accountInfo);
    const accountTotal = Number(microCcdToCcd(total));
    const accountAtDisposal = Number(microCcdToCcd(atDisposal));

    return (
        <>
            {shortNumber(accountTotal)}
            <ConcordiumLogo />
            {accountTotal !== accountAtDisposal && (
                <>
                    {` \u00B7 `} {shortNumber(accountAtDisposal)} <ConcordiumLogo />
                </>
            )}
        </>
    );
}

type Props = { onUpdateSelectedAccount: () => void };

function compareAsc(left: WalletCredential, right: WalletCredential): number {
    if (left.credName === '' && right.credName !== '') {
        return 1;
    }
    if (right.credName === '' && left.credName !== '') {
        return -1;
    }
    return left.credName?.localeCompare(right.credName) || left.address?.localeCompare(right.address);
}

function compareDesc(left: WalletCredential, right: WalletCredential): number {
    return compareAsc(right, left);
}

function Earning({ credential }: { credential: WalletCredential }) {
    const accountInfo = useAccountInfo(credential);
    const isEarning =
        accountInfo === undefined
            ? false
            : [AccountInfoType.Delegator, AccountInfoType.Baker].includes(accountInfo?.type);
    if (isEarning) {
        return <Percent />;
    }
    return null;
}

function AccountRow({
    credential,
    selectedAccount,
    onAccountClick,
    status,
}: {
    credential: WalletCredential;
    selectedAccount?: string;
    onAccountClick: () => void;
    status?: string;
}) {
    const accountInfo = useAccountInfo(credential);
    const isSuspended = useSuspendedStatus(accountInfo);
    const copyAddressToClipboard = useCopyAddress();

    const copyAddress = (event: React.MouseEvent<HTMLButtonElement, MouseEvent>, address: string) => {
        event.stopPropagation();
        copyAddressToClipboard(address);
    };

    return (
        <Button.Base
            className={clsx('main-header__account-selector_list-item', {
                active: credential.address === selectedAccount,
                suspend: isSuspended,
            })}
            onClick={onAccountClick}
        >
            <div className="account">
                {credential.address === selectedAccount && <CarretRight />}
                <div>
                    <Text.AdditionalSmall>{displayNameOrSplitAddress(credential)}</Text.AdditionalSmall>
                    {status && <div className="site-status">{status}</div>}
                </div>
            </div>
            <div className="balance">
                <Text.AdditionalSmall>
                    <CcdBalance credential={credential} />
                </Text.AdditionalSmall>
            </div>
            <div className="earning">
                <Earning credential={credential} />
            </div>
            <div className="copy">
                <Button.Base
                    as="span"
                    className="transparent button__icon"
                    onClick={(event) => copyAddress(event, credential.address)}
                >
                    <Copy />
                </Button.Base>
            </div>
        </Button.Base>
    );
}

export default function AccountSelector({ onUpdateSelectedAccount }: Props) {
    const { t } = useTranslation('x', { keyPrefix: 'header.accountSelector' });
    const credentialsLoading = useAtomValue(credentialsAtomWithLoading);
    const selectedAccount = useAtomValue(selectedAccountAtom);
    const nav = useNavigate();
    const { site, approved, select, prompt, error } = useAccountSwitch(onUpdateSelectedAccount);
    const [search, setSearch] = useState('');
    const [ascSort, setAscSort] = useState(true);
    const credentials = credentialsLoading.value ?? [];
    const filtered = useMemo(
        () =>
            credentials
                .filter((c) => c.address)
                .filter(
                    (credential) =>
                        credential.credName?.toLowerCase().includes(search.toLowerCase()) ||
                        credential.address?.toLowerCase().includes(search.toLowerCase())
                ),
        [search, credentials]
    );
    const sorted = useMemo(() => filtered.sort(ascSort ? compareAsc : compareDesc), [filtered, ascSort]);
    const selected = credentials.find((credential) => credential.address === selectedAccount);
    const recent = useAtomValue(siteAccountsAtom);
    const active = resolveSiteAccount(approved, site && recent[site.origin], selectedAccount);
    function status(address: string) {
        if (!approved?.length) return undefined;
        if (address === active) return t('active');
        return approved.includes(address) ? t('approved') : t('ask');
    }

    return (
        <div className="main-header__account-selector fade-menu-bg">
            <div className="main-header__account-selector_group">
                {prompt}
                {error}
                {site && (
                    <div className="site-heading">
                        <span dir="ltr">{site.origin}</span>
                        {approved && (
                            <button
                                type="button"
                                onClick={() => {
                                    onUpdateSelectedAccount();
                                    nav(
                                        generatePath(absoluteRoutes.settings.accounts.connectedSites.edit.path, {
                                            serviceName: encodeURIComponent(site.origin),
                                        })
                                    );
                                }}
                            >
                                {t('manage')} ({approved.length})
                            </button>
                        )}
                        {!approved?.length && selected && (
                            <button type="button" onClick={() => select(selected, true)}>
                                {t('connect')}
                            </button>
                        )}
                    </div>
                )}
                <div className="main-header__account-selector_search-form">
                    <Search
                        autoFocus
                        placeholder={t('searchBy')}
                        value={search}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
                    />
                    <Button.IconText
                        icon={<ArrowsUpDown />}
                        label={ascSort ? t('sortAsc') : t('sortDesc')}
                        onClick={() => setAscSort((a) => !a)}
                    />
                </div>
                <div className="main-header__account-selector_list">
                    {sorted.map((credential) => (
                        <AccountRow
                            key={credential.credId}
                            credential={credential}
                            selectedAccount={selectedAccount}
                            onAccountClick={() => select(credential)}
                            status={status(credential.address)}
                        />
                    ))}
                </div>
            </div>
        </div>
    );
}
