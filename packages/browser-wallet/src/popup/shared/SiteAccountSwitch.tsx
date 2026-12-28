import React, { useEffect, useRef, useState } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { InternalMessageType } from '@messaging';
import { networkConfigurationAtom } from '@popup/store/settings';
import { storedAllowlistAtom } from '@popup/store/account';
import { popupMessageHandler } from '@popup/shared/message-handler';
import { AccountSwitch, activeSiteTab, SiteTab, switchAction } from '@shared/siteSwitch';
import { WalletCredential } from '@shared/storage/types';

type Choice = { request: AccountSwitch; name: string; network: string };

function Approval({
    choice,
    submit,
    cancel,
    busy,
}: {
    choice: Choice;
    submit(action: 'approve' | 'wallet'): void;
    cancel(): void;
    busy: boolean;
}) {
    const { t } = useTranslation('x', { keyPrefix: 'header.accountSelector' });
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);
    const { request, name, network } = choice;
    return (
        <dialog
            ref={ref}
            aria-labelledby="switch-account-heading"
            className="site-switch"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) cancel();
            }}
        >
            <h3 id="switch-account-heading">{t('confirm')}</h3>
            <p dir="ltr">{request.site?.origin}</p>
            <p>
                {network} · {name}
            </p>
            <p dir="ltr">{request.address}</p>
            <p>{request.approved?.length ? t('link') : t('share')}</p>
            <button type="button" disabled={busy} onClick={() => submit('approve')}>
                {t('approve')}
            </button>
            <button type="button" disabled={busy} onClick={() => submit('wallet')}>
                {t('walletOnly')}
            </button>
            <button type="button" disabled={busy} onClick={cancel}>
                {t('cancel')}
            </button>
        </dialog>
    );
}

// Only explicit clicks use this flow. Recovery and network changes must never open a permission prompt.
export function useAccountSwitch(onDone: () => void) {
    const { t } = useTranslation('x', { keyPrefix: 'header.accountSelector' });
    const network = useAtomValue(networkConfigurationAtom);
    const allowlist = useAtomValue(storedAllowlistAtom);
    const [site, setSite] = useState<SiteTab>();
    const [choice, setChoice] = useState<Choice>();
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);
    useEffect(() => {
        let live = true;
        activeSiteTab()
            .catch(() => undefined)
            .then((tab) => {
                if (live) {
                    setSite(tab);
                    setReady(true);
                }
            });
        return () => {
            live = false;
        };
    }, []);
    const approved = site ? allowlist.value[site.origin] : undefined;
    const submit = async (request: AccountSwitch) => {
        if (saving.current) return;
        saving.current = true;
        setBusy(true);
        try {
            const success = await popupMessageHandler.sendInternalMessage(InternalMessageType.SwitchAccount, request);
            if (success === true) onDone();
            else setFailed(true);
        } catch {
            setFailed(true);
        } finally {
            setChoice(undefined);
            setBusy(false);
            saving.current = false;
        }
    };
    const select = (credential: WalletCredential, explicit = false) => {
        if (busy || choice || !ready || allowlist.loading) return;
        setFailed(false);
        const { address, credName } = credential;
        const action = switchAction(approved, address, explicit);
        const request: AccountSwitch = {
            site,
            approved,
            address,
            genesisHash: network.genesisHash,
            action: action === 'ask' ? 'approve' : action,
        };
        if (action === 'ask') {
            setChoice({ request, name: credName, network: network.name });
        } else {
            submit(request);
        }
    };
    const prompt = choice && (
        <Approval
            choice={choice}
            busy={busy}
            cancel={() => setChoice(undefined)}
            submit={(action) => submit({ ...choice.request, action })}
        />
    );
    return { site, approved, select, prompt, error: failed && <p role="alert">{t('failed')}</p> };
}
