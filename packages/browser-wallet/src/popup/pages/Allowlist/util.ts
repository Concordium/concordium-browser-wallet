import { EventType } from '@concordium/browser-wallet-api-helpers';
import { popupMessageHandler } from '@popup/shared/message-handler';
import { SiteNetworks, reconcileSites, remember } from '@shared/siteAccounts';
import { ChromeStorageKey, WalletCredential } from '@shared/storage/types';

// Share the switcher's lock and batch both keys. An editor must never restore a stale grant for another origin.
export async function handleAllowlistEntryUpdate(
    origin: string,
    genesisHash: string,
    expected: string[] | undefined,
    accounts?: string[]
) {
    return navigator.locks.request('wallet-site-accounts', async () => {
        const {
            NetworkConfiguration: network,
            Credentials,
            Allowlist,
            SelectedAccount,
            SiteAccounts,
        } = ChromeStorageKey;
        const values = await chrome.storage.local.get([network, Credentials, Allowlist, SelectedAccount, SiteAccounts]);
        const credentials: WalletCredential[] = values[Credentials]?.[genesisHash] ?? [];
        const addresses = credentials.map((c) => c.address);
        if (values[network]?.genesisHash !== genesisHash || accounts?.some((a) => !addresses.includes(a))) {
            throw new Error('The network or available accounts changed');
        }
        const all: SiteNetworks = values[Allowlist] ?? {};
        const histories: SiteNetworks = values[SiteAccounts] ?? {};
        const selected: string | undefined = values[SelectedAccount];
        const grants = { ...all[genesisHash] };
        if (JSON.stringify(expected) !== JSON.stringify(grants[origin])) {
            throw new Error('Site permissions changed. Review the current selection before editing.');
        }
        const previous = grants[origin] ?? [];
        const history = reconcileSites(grants, histories[genesisHash], selected, addresses);
        const before = history[origin]?.[0];
        if (accounts) grants[origin] = accounts;
        else delete grants[origin];
        const next = reconcileSites(grants, history, selected, addresses);
        if (selected && accounts?.includes(selected) && !previous.includes(selected)) {
            next[origin] = remember(next[origin] ?? [], selected);
        }
        await chrome.storage.local.set({
            [Allowlist]: { ...all, [genesisHash]: grants },
            [SiteAccounts]: { ...histories, [genesisHash]: next },
        });
        for (const account of previous.filter((a) => !accounts?.includes(a))) {
            await popupMessageHandler.broadcastToUrl(EventType.AccountDisconnected, origin, account);
        }
        const active = next[origin]?.[0];
        if (active && active !== before && (before || all[genesisHash]?.[origin])) {
            await popupMessageHandler.broadcastToUrl(EventType.AccountChanged, origin, active);
        }
    });
}
