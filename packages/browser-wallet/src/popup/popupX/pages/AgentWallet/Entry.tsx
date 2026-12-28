import React, { useState } from 'react';
import { useAtomValue } from 'jotai';
import { useLocation, useNavigate } from 'react-router-dom';
import { credentialsAtom, selectedCredentialAtom } from '@popup/store/account';
import { networkConfigurationAtom } from '@popup/store/settings';
import { testnet } from '@shared/constants/networkConfiguration';
import { CreationStatus } from '@shared/storage/types';
import { absoluteRoutes } from '@popup/popupX/constants/routes';
import { AccountAddress } from '@concordium/web-sdk';
import AgentWallet, { Robot } from './AgentWallet';
import { send } from './model';

export default function AgentEntry() {
    const current = useAtomValue(selectedCredentialAtom);
    const credentials = useAtomValue(credentialsAtom);
    const network = useAtomValue(networkConfigurationAtom);
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    if (
        pathname !== absoluteRoutes.home.path ||
        current?.status !== CreationStatus.Confirmed ||
        network.genesisHash !== testnet.genesisHash
    )
        return null;
    const owner = AccountAddress.fromBase58(current.address);
    const payers = credentials.filter(
        (c) =>
            c.status === CreationStatus.Confirmed &&
            !AccountAddress.isAlias(owner, AccountAddress.fromBase58(c.address))
    );
    return (
        <>
            <button
                type="button"
                className="agent-launch"
                title="Agent wallets"
                aria-label="Agent wallets"
                onClick={() => setOpen(true)}
            >
                <Robot />
            </button>
            {open && (
                <AgentWallet
                    key={current.address}
                    owner={current.address}
                    payers={payers.map((c) => c.address)}
                    call={send}
                    close={() => setOpen(false)}
                    create={() => navigate(absoluteRoutes.settings.createAccount.path)}
                />
            )}
        </>
    );
}
