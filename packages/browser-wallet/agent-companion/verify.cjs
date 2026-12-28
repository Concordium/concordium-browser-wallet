// Executed by the wallet test suite. No browser, network RPC, chain keys or funded accounts required.
const assert = require('node:assert/strict');
const { service } = require('./service.cjs');
const { units } = require('./policy.cjs');
const client = 'did:key:reviewOnly';
const caps = { per: '5', daily: '8', total: '10', count: 2 };
const rules = { automatic: true, merchants: null, expires: 0, assets: { CCD: caps, DEMO: caps } };
const profile = { client, owner: 'owner-1', payer: 'payer-1', token: '12', fresh: true, rules };
const example = { asset: 'CCD', amount: '5', origin: 'https://shop.example', order: 'demo' };
async function verify() {
    for (const bad of ['', '-1', '1.0', '01', '1e3', 1, {}, '18446744073709551616']) assert.throws(() => units(bad));
    let disk = null,
        time = Date.UTC(2026, 1, 1),
        fail = false,
        signed = 0;
    function boot() {
        return service({
            client,
            load: () => structuredClone(disk),
            save: (s) => {
                disk = structuredClone(s);
            },
            now: () => time,
            sign: async () => {
                signed++;
                if (fail) throw Error('lost');
                return 'a'.repeat(64);
            },
        });
    }
    let api = boot();
    const send = (op, args = {}, auth) => api.dispatch({ role: 'wallet', op, auth, args });
    const agent = (op, args) => api.dispatch({ role: 'agent', op, args });
    const propose = (order, extra = {}) => agent('propose_payment', { ...example, order, ...extra });
    await assert.rejects(send('pair', { pin: '00000000' }), /invalid_code/);
    let { auth } = await send('pair', { pin: api.pin });
    await assert.rejects(send('pair', { pin: api.pin }), /start_again/);
    await assert.rejects(send('status'), /unpaired/);
    const wallet = (op, args = {}) => send(op, { epoch: disk.epoch, ...args }, auth);
    const grant = (p = profile) => wallet('configure', { profile: p });
    await assert.rejects(grant({ ...profile, fresh: false }), /review_only/);
    await assert.rejects(grant({ ...profile, payer: profile.owner }), /invalid_subject/);
    await grant();
    await assert.rejects(propose('unfunded'), /insufficient_balance/);
    await assert.rejects(wallet('start', { until: 0, remaining: { CCD: '0', DEMO: '0' } }), /unfunded/);
    for (const asset of ['CCD', 'DEMO']) await wallet('credit', { asset, amount: '20' });
    await assert.rejects(propose('invalid', { amount: '6' }), /over_limit/);
    await assert.rejects(propose('invalid', { asset: 'constructor' }), /unsupported_asset/);
    await assert.rejects(propose('invalid', { key: 'unexpected' }), /invalid_input/);
    await assert.rejects(propose('invalid', { origin: 'http://localhost' }), /invalid_merchant/);
    const cancel = await propose('cancel');
    assert.equal((await agent('cancel_proposal', { id: cancel.id })).status, 'cancelled');
    await assert.rejects(wallet('approve', { id: cancel.id }), /stale_review/);
    const old = await propose('old');
    time += 120001;
    await assert.rejects(wallet('approve', { id: old.id }), /stale_review/);
    const first = await propose('one');
    assert.equal(first.status, 'pending');
    assert.deepEqual(Object.keys(first).sort(), ['id', 'simulation', 'status']);
    await assert.rejects(agent('approve', { id: first.id }), /unknown_method/);
    await assert.rejects(propose('one', { amount: '3' }), /order_conflict/);
    await assert.rejects(propose('two'), /review_pending/);
    const second = first;
    const attempts = await Promise.allSettled([first, second].map((o) => wallet('approve', { id: o.id })));
    assert.deepEqual(
        attempts.map((a) => a.status),
        ['fulfilled', 'rejected']
    );
    assert.equal(signed, 1);
    assert.equal((await propose('one')).status, 'simulated');
    const epoch = disk.epoch;
    await grant({ ...profile, rules: { ...rules, merchants: ['https://allowed.example'] } });
    await assert.rejects(propose('blocked'), /merchant_blocked/);
    await assert.rejects(wallet('approve', { id: second.id, epoch }), /stale_review/);
    assert.equal((await wallet('status')).book.CCD.spent, '5');
    await grant();
    const start = () => wallet('start', { until: 0, remaining: { CCD: '5', DEMO: '5' } });
    await start();
    assert.equal((await propose('auto', { asset: 'DEMO' })).status, 'simulated');
    await assert.rejects(propose('more', { asset: 'DEMO', amount: '1' }), /session_limit/);
    assert.equal((await wallet('status')).book.CCD.spent, '5');
    assert.equal((await propose('last', { amount: '3' })).status, 'simulated');
    await assert.rejects(propose('excess', { amount: '1' }), /over_limit/);
    time += 86400000;
    await assert.rejects(propose('lifetime', { amount: '3' }), /over_limit/);
    fail = true;
    assert.equal((await propose('lost', { amount: '2' })).status, 'held');
    api = boot();
    await assert.rejects(wallet('status'), /unpaired/);
    await assert.rejects(propose('retry'), /not_paired/);
    ({ auth } = await send('pair', { pin: api.pin }));
    const restored = await wallet('status');
    assert.equal(restored.session, undefined);
    assert.equal(restored.grant.paused, true);
    assert.equal(restored.book.CCD.spent, '10');
    await grant();
    await assert.rejects(propose('held', { asset: 'DEMO' }), /settlement_unknown/);
    const lost = await propose('lost', { amount: '2' });
    await wallet('resolve', { id: lost.id });
    assert.equal((await propose('lost', { amount: '2' })).status, 'unconfirmed');
    assert.equal(signed, 4);
    await wallet('lock');
    await assert.rejects(propose('paused'), /inactive/);
    await wallet('revoke');
    await assert.rejects(propose('closed'), /not_paired/);
    await assert.rejects(wallet('status'), /unpaired/);
}
if (require.main === module)
    verify()
        .then(() => console.log('policy ok'))
        .catch((e) => {
            console.error(e);
            process.exitCode = 1;
        });
module.exports = { profile, example };
