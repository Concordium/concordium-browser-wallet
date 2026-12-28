// One policy engine for the MCP server and trusted wallet actions. All amounts are atomic strings.
// Review build: this asset catalogue is local. Never accept token precision or balances from an MCP caller.
const { randomUUID } = require('node:crypto');
const assets = Object.freeze({ CCD: 6, DEMO: 2 });
const maximum = 18446744073709551615n;
const day = (now) => new Date(now).toISOString().slice(0, 10);
function requireThat(test, code) {
    if (!test) throw new Error(code);
}
function fields(value, keys) {
    requireThat(
        value &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.keys(value).length === keys.length &&
            keys.every((k) => Object.hasOwn(value, k)),
        'invalid_input'
    );
}
function units(value) {
    requireThat(
        typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) <= maximum,
        'invalid_units'
    );
    return BigInt(value);
}
function assetKey(asset) {
    requireThat(typeof asset === 'string' && Object.hasOwn(assets, asset), 'unsupported_asset');
    return asset;
}
function merchantOrigin(value) {
    requireThat(
        typeof value === 'string' && value.length < 256 && /^https:\/\/[a-z0-9.-]+$/.test(value),
        'invalid_merchant'
    );
    const uri = new URL(value);
    requireThat(
        uri.origin === value &&
            uri.hostname.includes('.') &&
            !uri.hostname.endsWith('.local') &&
            !/^[0-9.]+$/.test(uri.hostname),
        'invalid_merchant'
    );
    return value;
}
function policy(p) {
    fields(p, ['assets', 'automatic', 'merchants', 'expires']);
    fields(p.assets, Object.keys(assets));
    requireThat(
        typeof p.automatic === 'boolean' && Number.isSafeInteger(p.expires) && p.expires >= 0,
        'invalid_policy'
    );
    requireThat(
        p.merchants === null || (Array.isArray(p.merchants) && p.merchants.length > 0 && p.merchants.length <= 32),
        'invalid_merchant'
    );
    p.merchants?.forEach(merchantOrigin);
    for (const caps of Object.values(p.assets)) {
        fields(caps, ['per', 'daily', 'total', 'count']);
        const { per, daily, total, count } = caps;
        requireThat(
            units(per) <= units(daily) &&
                units(daily) <= units(total) &&
                Number.isSafeInteger(count) &&
                count >= 0 &&
                count <= 10000,
            'invalid_caps'
        );
    }
    return structuredClone(p);
}
function empty() {
    return { version: 1, epoch: 0, last: 0, grant: null, orders: {}, accounts: {} };
}
function configure(state, input, now) {
    fields(input, ['owner', 'token', 'payer', 'client', 'fresh', 'rules']);
    for (const key of ['owner', 'payer', 'client'])
        requireThat(typeof input[key] === 'string' && /^[A-Za-z0-9:_-]{6,150}$/.test(input[key]), 'invalid_subject');
    requireThat(
        typeof input.fresh === 'boolean' && input.owner !== input.payer && units(input.token) > 0n,
        'invalid_subject'
    );
    const rules = policy(input.rules);
    requireThat(!rules.automatic || input.fresh, 'review_only');
    requireThat(!rules.expires || rules.expires > now, 'expired');
    requireThat(
        !state.grant ||
            (state.grant.owner === input.owner &&
                state.grant.token === input.token &&
                state.grant.payer === input.payer &&
                state.grant.client === input.client),
        'revoke_first'
    );
    stop(state);
    const key = 'payer:' + input.payer;
    state.accounts[key] ??= Object.fromEntries(
        Object.keys(assets).map((a) => [a, { spent: '0', today: '0', count: 0, date: day(now), balance: '0' }])
    );
    state.grant = { ...input, rules, paused: false };
}
function stop(state) {
    state.epoch += 1;
    for (const o of Object.values(state.orders)) if (o.status === 'pending') o.status = 'cancelled';
    if (state.grant) state.grant.paused = true;
}
function ledger(state) {
    return state.grant ? state.accounts['payer:' + state.grant.payer] : null;
}
function validateOrder(args) {
    fields(args, ['order', 'origin', 'asset', 'amount']);
    requireThat(typeof args.order === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(args.order), 'invalid_order');
    merchantOrigin(args.origin);
    assetKey(args.asset);
    requireThat(units(args.amount) > 0n, 'invalid_units');
}
function assess(state, o, now, session) {
    const grant = state.grant;
    requireThat(grant && !grant.paused && o.epoch === state.epoch, 'inactive');
    requireThat(now >= state.last && now < o.expires && (!grant.rules.expires || now < grant.rules.expires), 'expired');
    requireThat(grant.rules.merchants === null || grant.rules.merchants.includes(o.origin), 'merchant_blocked');
    requireThat(
        !Object.values(state.orders).some((x) => x.payer === grant.payer && x.status === 'held'),
        'settlement_unknown'
    );
    const cap = grant.rules.assets[o.asset];
    const value = units(o.amount);
    const book = ledger(state)[o.asset];
    const today = day(now) === book.date;
    requireThat(
        value <= units(cap.per) &&
            value + units(book.spent) <= units(cap.total) &&
            value + (today ? units(book.today) : 0n) <= units(cap.daily) &&
            (today ? book.count : 0) < cap.count,
        'over_limit'
    );
    requireThat(value <= units(book.balance), 'insufficient_balance');
    if (session)
        requireThat(
            session.epoch === state.epoch &&
                (!session.until || session.until > now) &&
                value <= units(session.remaining[o.asset]),
            'session_limit'
        );
}
function propose(state, args, now, session) {
    validateOrder(args);
    const grant = state.grant;
    requireThat(grant && !grant.paused, 'inactive');
    const existing = Object.values(state.orders).find((x) => x.order === args.order && x.payer === grant.payer);
    if (existing) {
        requireThat(
            existing.client === grant.client &&
                existing.origin === args.origin &&
                existing.asset === args.asset &&
                existing.amount === args.amount,
            'order_conflict'
        );
        return { order: existing, replay: true };
    }
    requireThat(Object.keys(state.orders).length < 5000, 'journal_full');
    const o = {
        ...args,
        id: randomUUID(),
        epoch: state.epoch,
        payer: grant.payer,
        client: grant.client,
        expires: now + 120000,
        status: 'pending',
    };
    assess(state, o, now, session);
    requireThat(
        !Object.values(state.orders).some((x) => x.payer === grant.payer && x.status === 'pending' && x.expires > now),
        'review_pending'
    );
    state.orders[o.id] = o;
    return { order: o, replay: false };
}
function reserve(state, o, now, session) {
    requireThat(o.status === 'pending', 'already_handled');
    assess(state, o, now, session);
    const book = ledger(state)[o.asset];
    const cost = units(o.amount);
    if (book.date !== day(now)) {
        book.date = day(now);
        book.today = '0';
        book.count = 0;
    }
    book.today = String(units(book.today) + cost);
    book.spent = String(units(book.spent) + cost);
    book.balance = String(units(book.balance) - cost);
    book.count += 1;
    if (session) session.remaining[o.asset] = String(units(session.remaining[o.asset]) - cost);
    o.status = 'held';
}
module.exports = {
    empty,
    configure,
    stop,
    policy,
    units,
    ledger,
    propose,
    reserve,
    assetKey,
    requireThat,
    fields,
    assets,
    day,
};
