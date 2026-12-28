import { Buffer } from 'buffer';
import {
    AccountAddress,
    AccountInfo,
    AccountSigner,
    CcdAmount,
    ConcordiumGRPCClient,
    ContractAddress,
    Energy,
    Parameter,
    ReceiveName,
    ReturnValue,
    Transaction,
    TransactionExpiry,
    verifyAccountSignature,
} from '@concordium/web-sdk';

export interface Registry {
    genesis: string;
    index: bigint;
    subindex: bigint;
    module: string;
    nonceEncoding: 'tagged' | 'raw';
}

// A profile is a build-time choice. Never select a parser based on the size of an untrusted response.
export const officialRegistry: Registry = {
    genesis: '9dd9ca4d19e9393877d2c44b70f89acbfc0883c2243e5eeaecc0d1cd0503f478',
    index: BigInt(10082),
    subindex: BigInt(0),
    module: 'ba03e95330de2ad70cb8551d132bc7afe291b22068172a44e3a00dc09b63855f',
    nonceEncoding: 'tagged',
};

function ensure(valid: unknown): asserts valid {
    if (!valid) throw new Error('The registry response did not match the selected account, network or operation.');
}

function u64(value: bigint) {
    const b = Buffer.alloc(8);
    ensure(value >= BigInt(0) && value <= BigInt('18446744073709551615'));
    new DataView(b.buffer, b.byteOffset, 8).setBigUint64(0, value, true);
    return b;
}
function read64(b: Buffer, offset = 0) {
    return new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(offset, true);
}
function sized(b: Buffer) {
    const n = Buffer.alloc(4);
    n.writeUInt32LE(b.length);
    return Buffer.concat([n, b]);
}

export function publicCard(value: string) {
    const url = new URL(value);
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.href.includes('?') ||
        url.href.includes('#') ||
        url.href.length > 4096 ||
        url.hostname === 'localhost' ||
        url.hostname.endsWith('.local') ||
        url.hostname.endsWith('.') ||
        url.hostname.endsWith('.localhost') ||
        !url.hostname.includes('.') ||
        /^[0-9.]+$/.test(url.hostname)
    ) {
        throw new Error('Use a public HTTPS Agent Card URL without credentials, a query or a fragment.');
    }
    return url.href;
}

export function registrationBytes(card?: { url: string; hash?: string }) {
    const uri = card ? Buffer.concat([Buffer.from([1]), sized(Buffer.from(publicCard(card.url)))]) : Buffer.from([0]);
    if (card?.hash !== undefined) ensure(/^[0-9a-f]{64}$/.test(card.hash));
    const digest = card?.hash === undefined ? Buffer.from([0]) : Buffer.from(`01${card.hash}`, 'hex');
    // No external key reference and no initial metadata. The contract sets agentWallet to the owner.
    return Buffer.concat([uri, digest, Buffer.alloc(5)]).toString('hex');
}

export function parseNonce(bytes: Buffer, encoding: Registry['nonceEncoding']) {
    if (encoding === 'tagged') {
        ensure(bytes.length === 9 && bytes[0] === 1);
        return read64(bytes, 1);
    }
    ensure(encoding === 'raw' && bytes.length === 8);
    return read64(bytes);
}

export interface Binding {
    registry: Registry;
    owner: AccountAddress.Type;
    payer: AccountAddress.Type;
    token: bigint;
    nonce: bigint;
    deadline: bigint;
}
export function payerMessage({ registry, owner, payer, token, nonce, deadline }: Binding) {
    ensure(!AccountAddress.isAlias(owner, payer) && /^[0-9a-f]{64}$/.test(registry.genesis));
    // The signed token is a raw u64. The contract parameter below includes the CIS-2 length byte.
    return Buffer.concat([
        Buffer.from('CIS-8004/v1/setAgentWallet'),
        u64(token),
        AccountAddress.toBuffer(owner),
        AccountAddress.toBuffer(payer),
        u64(nonce),
        u64(deadline),
        u64(registry.index),
        u64(registry.subindex),
        Buffer.from(registry.genesis, 'hex'),
    ]);
}

export async function bindingBytes(binding: Binding, payerInfo: AccountInfo, sign: AccountSigner['sign']) {
    ensure(AccountAddress.equals(payerInfo.accountAddress, binding.payer));
    const message = payerMessage(binding);
    const signatures = await sign(Uint8Array.from(message).buffer);
    ensure(await verifyAccountSignature(message, signatures, payerInfo));
    // Contract AccountSignature encodes the Ed25519 scheme tag. It is not a transaction signature.
    const byte = (n: number) => {
        ensure(Number.isInteger(n) && n >= 0 && n <= 255);
        return Buffer.from([n]);
    };
    const encoded = Buffer.concat([
        byte(Object.keys(signatures).length),
        ...Object.entries(signatures).flatMap(([credential, keys]) => [
            byte(Number(credential)),
            byte(Object.keys(keys).length),
            ...Object.entries(keys).flatMap(([index, sig]) => {
                ensure(/^[a-f0-9]{128}$/i.test(sig));
                return [byte(Number(index)), byte(0), Buffer.from(sig, 'hex')];
            }),
        ]),
    ]);
    return Buffer.concat([
        Buffer.from([8]),
        u64(binding.token),
        AccountAddress.toBuffer(binding.payer),
        u64(binding.deadline),
        sized(encoded),
    ]).toString('hex');
}

export async function finalizedBinding(client: ConcordiumGRPCClient, registry: Registry, token: bigint) {
    const { genesisBlock, lastFinalizedBlock } = await client.getConsensusStatus();
    ensure(genesisBlock.toString() === registry.genesis);
    const contract = ContractAddress.create(registry.index, registry.subindex);
    const instance = await client.getInstanceInfo(contract, lastFinalizedBlock);
    ensure(instance.sourceModule.toString() === registry.module);
    const parameter = Parameter.fromHexString(Buffer.concat([Buffer.from([8]), u64(token)]).toString('hex'));
    async function read(name: string) {
        const r = await client.invokeContract(
            { contract, parameter, method: ReceiveName.fromString(`CIS-8004.${name}`) },
            lastFinalizedBlock
        );
        ensure(r.tag === 'success' && r.returnValue);
        return Buffer.from(ReturnValue.toBuffer(r.returnValue));
    }
    const [wallet, nonce, view] = await Promise.all([
        read('getAgentWallet'),
        read('getAgentWalletNonce'),
        read('agentOf'),
    ]);
    ensure((wallet.length === 1 && wallet[0] === 0) || (wallet.length === 33 && wallet[0] === 1));
    // Decode the native-agent subset of AgentView. Reject unsupported external references.
    ensure(view.length >= 41 && view[0] === 8 && read64(view, 1) === token);
    let offset = 41;
    const option = () => {
        const tag = view[offset];
        offset += 1;
        ensure(tag === 0 || tag === 1);
        return tag === 1;
    };
    if (option()) {
        const size = view.readUInt32LE(offset);
        ensure(size <= 4096);
        offset += 4 + size;
    }
    if (option()) offset += 32;
    ensure(!option() && view.subarray(offset, offset + wallet.length).equals(wallet));
    offset += wallet.length;
    ensure(view[offset] === 0 && view.length === offset + 11 && view[offset + 9] === 0 && view[offset + 10] === 0);
    return {
        owner: AccountAddress.fromBuffer(Uint8Array.from(view.subarray(9, 41)).buffer).address,
        payer: wallet[0] ? AccountAddress.fromBuffer(Uint8Array.from(wallet.subarray(1)).buffer).address : undefined,
        nonce: parseNonce(nonce, registry.nonceEncoding),
        block: lastFinalizedBlock.toString(),
    };
}

export function registryUpdate(
    profile: Registry,
    name: 'register' | 'setAgentWallet',
    message: string,
    energy: bigint
) {
    ensure(energy > BigInt(0) && energy <= BigInt(100000) && /^(?:[a-f0-9]{2})+$/.test(message));
    return Transaction.updateContract(
        {
            address: ContractAddress.create(profile.index, profile.subindex),
            amount: CcdAmount.fromMicroCcd(BigInt(0)),
            receiveName: ReceiveName.fromString(`CIS-8004.${name}`),
            message: Parameter.fromHexString(message),
        },
        Energy.create(energy)
    );
}

export function mintRequest(
    registry: Registry,
    sender: AccountAddress.Type,
    nonce: number,
    card?: { url: string; hash?: string }
) {
    ensure(Number.isSafeInteger(nonce) && nonce > 0);
    ensure(Number.isSafeInteger(Number(registry.index)) && Number.isSafeInteger(Number(registry.subindex)));
    return {
        genesisHash: registry.genesis,
        sender: sender.address,
        nonce,
        payload: {
            header: { executionEnergyAmount: 30000 },
            payload: {
                type: 'update',
                amount: 0,
                address: { index: Number(registry.index), subindex: Number(registry.subindex) },
                receiveName: 'CIS-8004.register',
                message: registrationBytes(card),
            },
        },
    };
}

export async function checkSponsorship(
    expected: ReturnType<typeof mintRequest>,
    response: unknown,
    sponsor: AccountInfo,
    now: Date
) {
    const tx = Transaction.signableFromJSON(response);
    ensure(
        tx.version === 1 &&
            tx.header.sponsor &&
            AccountAddress.equals(tx.header.sponsor.account, sponsor.accountAddress)
    );
    ensure(tx.header.sender.address === expected.sender && tx.header.nonce.value === BigInt(expected.nonce));
    const lifetime = TransactionExpiry.toDate(tx.header.expiry).getTime() - now.getTime();
    ensure(lifetime > 0 && lifetime <= 600000 && tx.header.numSignatures === BigInt(1));
    const { payload } = expected.payload;
    const original = registryUpdate(
        { ...officialRegistry, index: BigInt(payload.address.index), subindex: BigInt(payload.address.subindex) },
        'register',
        payload.message,
        BigInt(expected.payload.header.executionEnergyAmount)
    );
    const unsigned = { ...tx, signatures: { sender: {} } };
    ensure(
        Transaction.toJSONString(
            original
                .addMetadata({ sender: tx.header.sender, nonce: tx.header.nonce, expiry: tx.header.expiry })
                .addSponsor(sponsor.accountAddress, tx.header.sponsor.numSignatures)
                .build()
        ) === Transaction.toJSONString(unsigned)
    );
    ensure(
        Object.keys(tx.signatures.sender).length === 0 &&
            tx.signatures.sponsor &&
            (await Transaction.verifySignature(tx, tx.signatures.sponsor, sponsor))
    );
    return tx;
}

export function registeredToken(events: string[], owner: AccountAddress.Type) {
    const matches = events.filter((e) => /^f008[0-9a-f]{80}$/.test(e));
    ensure(matches.length === 1);
    const receipt = Buffer.from(matches[0], 'hex');
    ensure(receipt.subarray(10).equals(Buffer.from(AccountAddress.toBuffer(owner))));
    const initial = `f5${matches[0].slice(2, 20)}01${matches[0].slice(20)}`;
    ensure(events.filter((e) => e.startsWith('f5')).length === 1 && events.includes(initial));
    return read64(receipt, 2);
}

// Maintainer integration boundary. Only the trusted wallet may supply the pinned profile and sponsor.
// Never call this from an MCP tool. Even a preflight discloses the owner and URL to the sponsor.
export async function prepareRegistration(
    client: ConcordiumGRPCClient,
    registry: Registry,
    sender: AccountAddress.Type,
    sponsor: AccountAddress.Type,
    card?: { url: string; hash?: string }
) {
    const { genesisBlock, lastFinalizedBlock } = await client.getConsensusStatus();
    ensure(genesisBlock.toString() === registry.genesis && !AccountAddress.isAlias(sender, sponsor));
    const contract = ContractAddress.create(registry.index, registry.subindex);
    const info = await client.getInstanceInfo(contract, lastFinalizedBlock);
    ensure(info.sourceModule.toString() === registry.module);
    const { nonce, allFinal } = await client.getNextAccountNonce(sender);
    ensure(allFinal);
    const expected = mintRequest(registry, sender, Number(nonce.value), card);
    const sponsorInfo = await client.getAccountInfo(sponsor, lastFinalizedBlock);
    ensure(AccountAddress.equals(sponsorInfo.accountAddress, sponsor));
    const response = await fetch('https://registry-sponsor-service.concordium.com/sponsor', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(expected),
        signal: AbortSignal.timeout(10000),
    });
    ensure(response.ok && response.body);
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            ensure(length <= 65536);
            chunks.push(Buffer.from(value));
        }
    } finally {
        await reader.cancel();
    }
    return checkSponsorship(expected, JSON.parse(Buffer.concat(chunks).toString('utf8')), sponsorInfo, new Date());
}

// Return the exact operation for a separate owner review. No fee fallback or submission here.
export async function prepareBinding(
    client: ConcordiumGRPCClient,
    registry: Registry,
    token: bigint,
    owner: AccountAddress.Type,
    payer: AccountAddress.Type,
    sign: AccountSigner['sign']
) {
    const before = await finalizedBinding(client, registry, token);
    // Only a new registration with its initial owner binding is in scope. Never rotate silently.
    ensure(before.owner === owner.address && before.payer === owner.address);
    const payerInfo = await client.getAccountInfo(payer);
    const deadline = BigInt(Date.now() + 600000);
    const message = await bindingBytes(
        { registry, token, owner, payer, nonce: before.nonce, deadline },
        payerInfo,
        sign
    );
    const after = await finalizedBinding(client, registry, token);
    ensure(
        before.owner === after.owner &&
            before.payer === after.payer &&
            before.nonce === after.nonce &&
            BigInt(Date.now()) < deadline
    );
    const energy = BigInt(100000);
    const result = await client.invokeContract({
        invoker: owner,
        contract: ContractAddress.create(registry.index, registry.subindex),
        method: ReceiveName.fromString('CIS-8004.setAgentWallet'),
        parameter: Parameter.fromHexString(message),
        energy: Energy.create(energy),
    });
    ensure(result.tag === 'success');
    return {
        deadline,
        operation: registryUpdate(registry, 'setAgentWallet', message, energy),
        energyUsed: result.usedEnergy,
    };
}
