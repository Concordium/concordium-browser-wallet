// Offline Testnet conformance signer. There is deliberately no import-key, raw-sign or submit operation.
// Generate disposable credentials inside the child and return only a receipt digest to the parent.
const { randomBytes, createHash } = require('node:crypto');
const { requireThat, units, assets, assetKey } = require('./policy.cjs');
async function receipt({ amount, asset, origin, id }) {
    // Node 18 CI has Web Crypto under node:crypto. Use dynamic imports for the SDK's ESM entry points.
    globalThis.crypto ??= require('node:crypto').webcrypto;
    const { AccountAddress, CcdAmount, Transaction, SequenceNumber, TransactionExpiry, buildBasicAccountSigner } =
        await import('@concordium/web-sdk');
    const { TokenId, TokenAmount, CborAccountAddress, createTokenUpdatePayload, parseTokenUpdatePayload } =
        await import('@concordium/web-sdk/plt');
    const account = (name) =>
        AccountAddress.fromBuffer(
            Uint8Array.from(
                createHash('sha256')
                    .update('offline:' + name)
                    .digest()
            ).buffer
        );
    const value = units(amount);
    const payee = account(origin);
    const builder =
        assetKey(asset) === 'CCD'
            ? Transaction.transfer({ toAddress: payee, amount: CcdAmount.fromMicroCcd(value) })
            : Transaction.tokenUpdate(
                  createTokenUpdatePayload(TokenId.fromString(asset), {
                      transfer: {
                          amount: TokenAmount.create(value, assets[asset]),
                          recipient: CborAccountAddress.fromAccountAddress(payee),
                      },
                  })
              );
    // Even if a test transaction leaked it would be expired and unrelated to any wallet credential.
    const tx = builder
        .addMetadata({
            sender: account('payer:' + id),
            nonce: SequenceNumber.create(1n),
            expiry: TransactionExpiry.fromEpochSeconds(1000000000n),
        })
        .addSponsor(account('facilitator'))
        .build();
    const signed = await Transaction.sign(tx, buildBasicAccountSigner(randomBytes(32).toString('hex')));
    const partial = Transaction.signableFromJSON(JSON.parse(Transaction.toJSONString(signed)));
    requireThat(
        partial.version === 1 &&
            partial.signatures.sender[0][0] &&
            !Object.keys(partial.signatures.sponsor || {}).length,
        'unexpected_signatures'
    );
    if (asset !== 'CCD') {
        const parsed = parseTokenUpdatePayload(partial.payload);
        const { transfer } = parsed.operations[0];
        requireThat(
            parsed.operations.length === 1 &&
                transfer.amount.value === value &&
                transfer.amount.decimals === assets[asset] &&
                CborAccountAddress.toBase58(transfer.recipient) === payee.address,
            'wrong_transfer'
        );
    }
    const final = Transaction.finalize(
        await Transaction.sponsor(partial, buildBasicAccountSigner(randomBytes(32).toString('hex')))
    );
    return createHash('sha256').update(Transaction.serializeBlockItem(final)).digest('hex');
}
if (require.main === module) {
    process.once('message', (order) =>
        receipt(order)
            .then((digest) => process.send({ digest }, () => process.disconnect()))
            .catch(() => process.exit(1))
    );
}
module.exports = receipt;
