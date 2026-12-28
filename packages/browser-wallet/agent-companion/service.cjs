const { fork } = require('node:child_process');
const { randomBytes, createHash, randomInt, timingSafeEqual } = require('node:crypto');
const {
    empty,
    configure,
    stop,
    units,
    ledger,
    propose,
    reserve,
    assetKey,
    requireThat,
    fields,
    assets,
    day,
} = require('./policy.cjs');
const hash = (value) => createHash('sha256').update(value).digest();
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(hash(a), hash(b));
const safeResult = (o) => ({
    id: o.id,
    status: o.status,
    simulation: true,
    ...(o.receipt ? { receipt: o.receipt } : {}),
});
function signOffline(o) {
    return new Promise((resolve, reject) => {
        const child = fork(require.resolve('./receipt.cjs'), [], {
            env: {},
            execArgv: [],
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        });
        const timer = setTimeout(() => child.kill(), 15000);
        child.on('message', (r) => {
            if (/^[a-f0-9]{64}$/.test(r.digest)) resolve(r.digest);
        });
        child.once('error', reject);
        child.once('exit', () => {
            clearTimeout(timer);
            reject(new Error('receipt_unavailable'));
        });
        child.send({ amount: o.amount, asset: o.asset, origin: o.origin, id: o.id });
    });
}
function service({ load, save, client, now = Date.now, sign = signOffline }) {
    let state = load() || empty(),
        session,
        authority,
        locked = false;
    const pin = String(randomInt(10000000, 100000000)),
        expires = now() + 300000;
    let tries = 0;
    function commit() {
        state.last = Math.max(now(), state.last);
        // A failed write invalidates the whole process. Never sign against a partially committed reservation.
        try {
            save(state);
        } catch {
            locked = true;
            session = undefined;
            throw new Error('storage_failure');
        }
    }
    stop(state);
    commit();
    const snapshot = () => ({
        client,
        epoch: state.epoch,
        grant: state.grant,
        session,
        book: ledger(state),
        orders: Object.values(state.orders)
            .filter((o) => state.grant && o.client === client && o.payer === state.grant.payer)
            .slice(-32)
            .reverse(),
    });
    async function pay(o) {
        reserve(state, o, now(), session);
        commit();
        try {
            const receipt = await sign(o);
            o.receipt = receipt;
            o.status = 'simulated';
        } catch {
            // Leave the durable hold intact. Never resubmit a partially completed order.
            return;
        }
        commit();
    }
    async function handle({ role, op, args = {}, auth }) {
        requireThat(!locked, 'storage_failure');
        const time = now();
        requireThat(time >= state.last, 'clock_rollback');
        if (session && session.until && session.until <= time) session = undefined;
        for (const o of Object.values(state.orders))
            if (o.status === 'pending' && o.expires <= time) o.status = 'expired';
        if (role === 'wallet' && op === 'pair') {
            requireThat(!authority && time < expires && tries < 5, 'start_again');
            tries += 1;
            requireThat(same(pin, args.pin), 'invalid_code');
            tries = 5;
            authority = randomBytes(32).toString('hex');
            return { auth: authority, ...snapshot() };
        }
        if (role === 'agent') {
            requireThat(authority && state.grant?.client === client, 'not_paired');
            if (op === 'propose_payment') {
                const { order, replay } = propose(state, args, time, session);
                if (!replay) {
                    commit();
                    if (session) await pay(order);
                }
                return safeResult(order);
            }
            fields(args, ['id']);
            const o = state.orders[args.id];
            requireThat(
                Object.hasOwn(state.orders, args.id) && o.client === client && o.payer === state.grant.payer,
                'not_found'
            );
            if (op === 'cancel_proposal' && o.status === 'pending') {
                o.status = 'cancelled';
                commit();
            } else requireThat(op === 'payment_status' || op === 'cancel_proposal', 'unknown_method');
            return safeResult(o);
        }
        requireThat(role === 'wallet' && same(auth, authority), 'unpaired');
        if (op === 'status') return snapshot();
        if (op === 'try') {
            requireThat(args.epoch === state.epoch, 'stale_review');
            delete args.epoch;
            const { order, replay } = propose(state, args, time, session);
            if (!replay) {
                commit();
                if (session) await pay(order);
            }
            return snapshot();
        }
        if (op === 'lock') {
            stop(state);
            session = undefined;
            commit();
            return snapshot();
        }
        requireThat(args.epoch === state.epoch, 'stale_review');
        switch (op) {
            case 'configure':
                requireThat(args.profile.client === client, 'wrong_client');
                configure(state, args.profile, time);
                session = undefined;
                break;
            case 'revoke':
                stop(state);
                state.grant = null;
                session = undefined;
                commit();
                authority = undefined;
                return { revoked: true };
            case 'credit': {
                const book = ledger(state)[assetKey(args.asset)];
                const next = String(units(book.balance) + units(args.amount));
                units(next);
                book.balance = next;
                break;
            }
            case 'start': {
                const g = state.grant;
                requireThat(
                    g && !g.paused && g.fresh && g.rules.automatic && (!g.rules.expires || time < g.rules.expires),
                    'review_only'
                );
                requireThat(
                    Number.isSafeInteger(args.until) &&
                        (args.until === 0 || args.until > time) &&
                        (!g.rules.expires || (args.until && args.until <= g.rules.expires)),
                    'invalid_duration'
                );
                fields(args.remaining, Object.keys(assets));
                let funded = false;
                for (const asset of Object.keys(assets)) {
                    const amount = units(args.remaining[asset]);
                    if (amount) {
                        const book = ledger(state)[asset],
                            caps = g.rules.assets[asset];
                        requireThat(
                            amount <= units(book.balance) &&
                                amount + units(book.spent) <= units(caps.total) &&
                                units(caps.per) > 0n &&
                                caps.count > 0,
                            'invalid_session_cap'
                        );
                        funded = true;
                    }
                }
                requireThat(funded, 'unfunded');
                session = { epoch: state.epoch, until: args.until, remaining: { ...args.remaining } };
                break;
            }
            case 'end':
                session = undefined;
                break;
            case 'resolve': {
                const o = state.orders[args.id];
                requireThat(o?.payer === state.grant?.payer && o?.status === 'held', 'not_held');
                // Offline-only harness: no broadcast capability. Retain consumed exposure even on lost receipt.
                o.status = 'unconfirmed';
                break;
            }
            case 'approve':
            case 'decline': {
                const o = state.orders[args.id];
                requireThat(o?.status === 'pending' && o.epoch === args.epoch, 'stale_review');
                if (op === 'approve') await pay(o);
                else o.status = 'declined';
                break;
            }
            default:
                throw new Error('unknown_method');
        }
        commit();
        return snapshot();
    }
    // Native messages and MCP calls share one serial writer, including across concurrent clients.
    let queue = Promise.resolve();
    function dispatch(req) {
        const next = queue.then(() => handle(req));
        queue = next.catch(() => {});
        return next;
    }
    return { dispatch, pin };
}
module.exports = { service };
