import { EventType } from '@concordium/browser-wallet-api-helpers';
import { ExtensionMessageHandler } from '@messaging';
import { AccountSwitch, activeSiteTab, planSwitch, sameSiteTab } from '@shared/siteSwitch';
import { ChromeStorageKey, NetworkConfiguration, WalletCredential } from '@shared/storage/types';
import { SiteNetworks, reconcileSites, remember } from '@shared/siteAccounts';
import bgMessageHandler from './message-handler';
import { memoryStoreAccess, MemoryStoreKeys } from './memory-store';

async function commitSwitch(request: AccountSwitch): Promise<boolean> {
    const { address, genesisHash, site } = request;
    if (site && !sameSiteTab(site, await activeSiteTab())) return false;
    const {
        NetworkConfiguration: networkKey,
        Credentials,
        Allowlist,
        SelectedAccount,
        SiteAccounts,
    } = ChromeStorageKey;
    const values = await chrome.storage.local.get([networkKey, Credentials, Allowlist, SelectedAccount, SiteAccounts]);
    const network: NetworkConfiguration | undefined = values[networkKey];
    const credentials: WalletCredential[] = values[Credentials]?.[genesisHash] ?? [];
    if (
        !memoryStoreAccess(MemoryStoreKeys.Passcode).get() ||
        network?.genesisHash !== genesisHash ||
        !address ||
        !credentials.some((credential) => credential.address === address)
    )
        return false;

    const all: Record<string, Record<string, string[]>> = values[Allowlist] ?? {};
    const grants = all[genesisHash] ?? {};
    const histories: SiteNetworks = values[SiteAccounts] ?? {};
    const history = reconcileSites(
        grants,
        histories[genesisHash],
        values[SelectedAccount],
        credentials.map((c) => c.address)
    );
    const plan = planSwitch(request, site && grants[site.origin], site && history[site.origin]?.[0]);
    if (!plan) return false;

    // One storage change wakes the existing Jotai listeners. Do not also broadcast from selectedAccountAtom.
    const update: Record<string, unknown> = { [SelectedAccount]: address };
    if (site && plan.grants) {
        update[Allowlist] = { ...all, [genesisHash]: { ...grants, [site.origin]: plan.grants } };
    }
    if (site && request.action !== 'wallet') {
        history[site.origin] = remember(history[site.origin] ?? [], address);
    }
    update[SiteAccounts] = { ...histories, [genesisHash]: history };
    await chrome.storage.local.set(update);
    if (site && plan.notify) {
        const latest = await chrome.storage.local.get([networkKey, Allowlist, SelectedAccount]);
        if (
            latest[networkKey]?.genesisHash === genesisHash &&
            latest[SelectedAccount] === address &&
            latest[Allowlist]?.[genesisHash]?.[site.origin]?.includes(address) &&
            memoryStoreAccess(MemoryStoreKeys.Passcode).get()
        ) {
            await bgMessageHandler.broadcastToUrl(EventType.AccountChanged, site.origin, address);
        }
    }
    return true;
}

export const switchAccount: ExtensionMessageHandler = ({ payload }, sender, respond) => {
    // A web page can relay messages through the content bridge. Only a wallet page may change grants.
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('/'))) {
        return respond(false);
    }
    navigator.locks.request('wallet-site-accounts', () => commitSwitch(payload)).then(respond, () => respond(false));
    return true;
};
