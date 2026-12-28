import { Buffer } from 'buffer';
import {
    AccountAddress,
    AccountInfo,
    AccountSigner,
    SequenceNumber,
    Transaction,
    TransactionExpiry,
} from '@concordium/web-sdk';
import {
    bindingBytes,
    checkSponsorship,
    mintRequest,
    officialRegistry,
    registeredToken,
    registryUpdate,
} from './registry';

// Exercise the wire format without touching the vault, RPC or the sponsor service.
// Use an expired transaction and unregistered throwaway keys. Nothing signed leaves this module.
const fixtureTime = 1000000000;
const profile = { ...officialRegistry, genesis: '00'.repeat(32) };
const metadata = (sender: AccountAddress.Type) => ({
    sender,
    nonce: SequenceNumber.create(BigInt(1)),
    expiry: TransactionExpiry.fromEpochSeconds(BigInt(fixtureTime + 300)),
});

async function disposable(accountAddress: AccountAddress.Type) {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
    const verifyKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
    const signer: AccountSigner = {
        sign: async (digest) => ({
            0: { 0: Buffer.from(await crypto.subtle.sign('Ed25519', pair.privateKey, digest)).toString('hex') },
        }),
        getSignatureCount: () => BigInt(1),
    };
    const credentialPublicKeys = { threshold: 1, keys: { 0: { verifyKey } } };
    const account = {
        accountAddress,
        accountThreshold: 1,
        accountCredentials: { 0: { value: { contents: { credentialPublicKeys } } } },
    } as unknown as AccountInfo;
    return { signer, account };
}
export async function reviewMint(address: string, url: string, hash?: string) {
    const sender = AccountAddress.fromBase58(address);
    const request = mintRequest(profile, sender, 1, url ? { url, hash } : undefined);
    const sponsor = await disposable(AccountAddress.fromBuffer(crypto.getRandomValues(new Uint8Array(32)).buffer));
    const update = registryUpdate(
        profile,
        'register',
        request.payload.payload.message,
        BigInt(request.payload.header.executionEnergyAmount)
    );
    const unsigned = update.addMetadata(metadata(sender)).addSponsor(sponsor.account.accountAddress).build();
    const partial = await Transaction.sponsor(unsigned, sponsor.signer);
    const verified = await checkSponsorship(
        request,
        JSON.parse(Transaction.toJSONString(partial)),
        sponsor.account,
        new Date(fixtureTime * 1000)
    );
    const owner = await disposable(sender);
    Transaction.finalize(await Transaction.sign(verified, owner.signer));
    // Synthetic logs are scoped to the simulation. A live mint must use finalized, contract-filtered events.
    const token = Buffer.alloc(8);
    token.writeUInt32LE(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    const id = token.toString('hex');
    const who = Buffer.from(AccountAddress.toBuffer(sender)).toString('hex');
    return String(registeredToken([`f008${id}${who}`, `f508${id}01${who}`], sender));
}
export async function reviewBinding(token: string, address: string, payerAddress: string) {
    const owner = AccountAddress.fromBase58(address);
    const payer = AccountAddress.fromBase58(payerAddress);
    const { account, signer } = await disposable(payer);
    const message = await bindingBytes(
        {
            token: BigInt(token),
            owner,
            payer,
            nonce: BigInt(0),
            deadline: BigInt(fixtureTime * 1000),
            registry: profile,
        },
        account,
        signer.sign
    );
    const unsigned = registryUpdate(profile, 'setAgentWallet', message, BigInt(30000))
        .addMetadata(metadata(owner))
        .build();
    const sender = await disposable(owner);
    Transaction.finalize(await Transaction.sign(unsigned, sender.signer));
}
