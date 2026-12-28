import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AccountAddress } from '@concordium/web-sdk';
import {
    Asset,
    assets,
    Call,
    Cap,
    decimal,
    defaults,
    Grant,
    instructions,
    Order,
    Policy,
    quantity,
    short,
    show,
    State,
} from './model';
import { publicCard } from './registry';
import { reviewMint, reviewBinding } from './review';

export function Robot() {
    return (
        <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden="true"
        >
            <path d="M12 3v4M2 12v4m20-4v4M8 18h8" />
            <circle cx="12" cy="3" r="1.4" />
            <rect x="4" y="7" width="16" height="14" rx="4" />
            <path d="M9 12v2m6-2v2" />
        </svg>
    );
}
const views = {
    start: 'Agent wallets',
    identity: 'Register an agent',
    mint: 'Review sponsored ID',
    payer: 'Choose a payer',
    bind: 'Bind the payer',
    connect: 'Connect local MCP',
    pair: 'Pair this computer',
    limits: 'Spending limits',
    rules: 'Payment rules',
    confirm: 'Review permissions',
    home: 'Agent wallet',
    fund: 'Add test funds',
    shop: 'Try a payment',
    review: 'Review payment',
    activity: 'Activity',
    receipt: 'Payment details',
    access: 'Connections',
    away: 'Keep agent active',
    revoke: 'Revoke access',
    record: 'Agent identity',
};
type View = keyof typeof views;
const timeOptions = [
    ['0', 'Until revoked'],
    ['1', '1 hour'],
    ['24', '24 hours'],
    ['168', '7 days'],
    ['720', '30 days'],
    ['8760', '1 year'],
];
const dateText = (ms: number) => (ms ? new Date(ms).toLocaleString() : 'Until revoked');
const expiry = (hours: string) => (Number(hours) ? Date.now() + Number(hours) * 3600000 : 0);
const link = 'https://agent-registry.concordium.com/dashboard';
function Row({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="aw-row">
            <span>{title}</span>
            <strong>{children}</strong>
        </div>
    );
}
function Copy({ value }: { value: string }) {
    const [status, setStatus] = useState('Copy instructions');
    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
            setStatus('Copied');
        } catch {
            setStatus('Select and copy manually');
        }
    }
    return (
        <button type="button" className="aw-copy" onClick={copy}>
            <svg
                width="15"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
            >
                <rect x="5" y="5" width="9" height="10" rx="2" />
                <path d="M3 11H2V2h9v1" />
            </svg>
            <span aria-live="polite">{status}</span>
        </button>
    );
}
function Amount({ label, value, change }: { label: string; value: string; change: (text: string) => void }) {
    return (
        <label>
            {label}
            <input
                type="text"
                inputMode="decimal"
                value={value}
                maxLength={40}
                placeholder="0.00"
                onFocus={(e) => {
                    if (/^0(\.0+)?$/.test(e.currentTarget.value)) change('');
                }}
                onChange={(e) => change(e.currentTarget.value)}
            />
        </label>
    );
}
function Deadline({ change, value }: { value: string; change: (v: string) => void }) {
    return (
        <label>
            Duration
            <select value={value} onChange={(e) => change(e.currentTarget.value)}>
                {timeOptions.map(([n, title]) => (
                    <option key={n} value={n}>
                        {title}
                    </option>
                ))}
            </select>
        </label>
    );
}
function Currency({ value, change }: { value: Asset; change: (v: Asset) => void }) {
    return (
        <div className="aw-tabs">
            {assets.map((a) => (
                <button type="button" key={a} aria-pressed={a === value} onClick={() => change(a)}>
                    {a === 'CCD' ? 'CCD' : 'DEMO · PLT'}
                </button>
            ))}
        </div>
    );
}
function Caps({ currency, cap, save }: { currency: Asset; cap: Cap; save: (value: Cap) => void }) {
    const [form, setForm] = useState({
        per: decimal(cap.per, currency),
        daily: decimal(cap.daily, currency),
        total: decimal(cap.total, currency),
        count: String(cap.count),
    });
    const [error, setError] = useState('');
    function next() {
        try {
            const per = quantity(form.per, currency);
            const daily = quantity(form.daily, currency);
            const total = quantity(form.total, currency);
            if (BigInt(per) > BigInt(daily) || BigInt(daily) > BigInt(total) || !/^\d{1,4}$/.test(form.count))
                throw new Error('Check the daily and lifetime limits and payment count.');
            save({ per, daily, total, count: Number(form.count) });
        } catch (e) {
            setError(String(e));
        }
    }
    return (
        <>
            <div className="aw-grid">
                {(['per', 'daily', 'total', 'count'] as const).map((key, i) => (
                    <Amount
                        key={key}
                        label={['Per payment', 'Daily limit', 'Lifetime limit', 'Payments / day'][i]}
                        value={form[key]}
                        change={(v) => setForm({ ...form, [key]: v })}
                    />
                ))}
            </div>
            <small>Zero disables spending. Daily limits reset at midnight UTC. Lifetime spend survives edits.</small>
            {error && <p role="alert">{error}</p>}
            <button type="button" onClick={() => setForm({ per: '3', daily: '10', total: '50', count: '6' })}>
                Use sample limits
            </button>
            <button type="button" className="aw-primary" onClick={next}>
                {currency === 'CCD' ? 'Next · PLT limits' : 'Review payment rules'}
            </button>
        </>
    );
}

type Props = { owner: string; payers: string[]; call: Call; close: () => void; create: () => void };
type Setup = { hash?: string; token: string; url: string; payer: string; fresh: boolean; name: string };
const start: Setup = { token: '', url: '', payer: '', fresh: false, name: 'Atlas Research' };
export default function AgentWallet({ owner, payers, call, close, create }: Props) {
    const [view, setView] = useState<View>('start');
    const [setup, setSetup] = useState<Setup>(start);
    const [connected, setConnected] = useState<State>();
    const [pin, setPin] = useState('');
    const [visible, setVisible] = useState(true);
    const [accepted, accept] = useState(false);
    const [currency, select] = useState<Asset>('CCD');
    const [rules, setRules] = useState<Policy>(defaults);
    const [duration, setDuration] = useState('168');
    const [sessionTime, setSessionTime] = useState('24');
    const [cap, setCap] = useState({ CCD: '0', DEMO: '0' });
    const [list, setList] = useState('');
    const [origin, setOrigin] = useState('https://shop.example');
    const [value, setValue] = useState('');
    const [selected, pick] = useState<Order>();
    const [error, report] = useState('');
    const [busy, setBusy] = useState(false);
    const gate = useRef(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const key = `agentReviewDraft:${owner}`;
    const { payer, fresh, name, token, url } = setup;
    const grant = connected?.grant;
    const book = connected?.book;
    const pending = connected?.orders.find((o) => o.status === 'pending' || o.status === 'held');
    function go(page: View) {
        if (page === 'shop' || page === 'fund') setValue('');
        if (page !== 'pair') setPin('');
        setView(page);
        report('');
        accept(false);
        if (dialog.current) dialog.current.scrollTop = 0;
    }
    function patch(update: Partial<Setup>) {
        const next = { ...setup, ...update };
        setSetup(next);
        return next;
    }
    async function run(task: () => Promise<void> | void) {
        if (gate.current) return;
        gate.current = true;
        setBusy(true);
        report('');
        try {
            await task();
        } catch (e) {
            report(e instanceof Error ? e.message : 'Unable to complete this step.');
        } finally {
            gate.current = false;
            setBusy(false);
        }
    }
    async function send(op: string, args: Record<string, unknown> = {}) {
        const result = await call(op, { ...args, epoch: connected?.epoch });
        if (result.grant && result.grant.owner !== owner) throw new Error('Return to the paired owner account.');
        setConnected(result);
        return result;
    }
    useEffect(() => {
        const node = dialog.current;
        node?.showModal();
        let cancelled = false;
        async function restore() {
            const draft = (await chrome.storage.session.get(key))[key] as Setup | undefined;
            if (cancelled) return;
            if (draft) {
                setSetup(draft);
                setVisible(Boolean(draft.url));
            }
            try {
                const state = await call('status');
                if (cancelled || (state.grant && state.grant.owner !== owner)) return;
                setConnected(state);
                if (state.grant) {
                    const g = state.grant;
                    setSetup({
                        ...(draft?.token === g.token ? draft : { ...start, name: 'Agent wallet' }),
                        payer: g.payer,
                        fresh: g.fresh,
                        token: g.token,
                    });
                    setRules(g.rules);
                    setList(g.rules.merchants?.join(', ') || '');
                    go('home');
                }
            } catch {
                /* Installation and pairing are optional until the connection step. */
            }
        }
        restore().catch(() => report('Cannot read the saved session.'));
        return () => {
            cancelled = true;
            node?.close();
        };
    }, [owner, key, call]);
    function button(text: string, fn: () => void | Promise<void>, primary = false, disabled = false) {
        return (
            <button
                type="button"
                className={primary ? 'aw-primary' : ''}
                disabled={busy || disabled}
                onClick={() => run(fn)}
            >
                {text}
            </button>
        );
    }
    const jump = (title: string, page: View, primary = false) => button(title, () => go(page), primary);
    const check = (text: string) => (
        <label className="aw-check">
            <input type="checkbox" checked={accepted} onChange={(e) => accept(e.currentTarget.checked)} />
            {text}
        </label>
    );
    const record = (
        <a href={link} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
            Agent ID #{token} ↗
        </a>
    );
    const client = connected?.client;
    const details = (
        <section>
            <Row title="Registry">{record}</Row>
            <Row title="Owner">{short(owner)}</Row>
            <Row title="Payer">{short(payer)}</Row>
            {client && (
                <>
                    <small>Local MCP client DID</small>
                    <code>{client}</code>
                </>
            )}
        </section>
    );
    const scope = (p: Policy) => p.merchants?.join(', ') || 'Any eligible x402 merchant';
    function showOrder(o: Order) {
        pick(o);
        go(o.status === 'pending' ? 'review' : 'receipt');
    }
    function edit() {
        setRules(grant?.rules || rules);
        setList(grant?.rules.merchants?.join(', ') || '');
        select('CCD');
        go('limits');
    }
    const stats = book?.[currency];
    const limit = grant?.rules.assets[currency];
    const active = !!grant && !grant.paused && (!grant.rules.expires || grant.rules.expires > Date.now());
    const refresh = async () => {
        await send('status');
    };
    const mode = connected?.session ? 'Automatic' : 'Owner approval';
    const payLabel = connected?.session ? 'Simulate payment' : 'Review payment';
    const fallback = grant ? 'home' : 'start';
    function body() {
        switch (view) {
            case 'start':
                return (
                    <>
                        <section className="aw-hero">
                            <Robot />
                            <h3>Give your agent a budget</h3>
                            <p>Register with your wallet, choose a separate payer and connect a local MCP client.</p>
                        </section>
                        <Row title="Owner">{short(owner)}</Row>
                        <p>
                            Review mode uses local IDs, test balances and disposable signers. No keys leave your wallet.
                        </p>
                        {token
                            ? jump('Resume setup', payer ? 'connect' : 'payer', true)
                            : jump('Create agent wallet', 'identity', true)}
                        {jump('Connection guide', 'connect')}
                        {button('Reconnect companion', () => go('pair'))}
                    </>
                );
            case 'identity':
                return (
                    <>
                        <p>Primary registers first and owns the Agent ID.</p>
                        <section>
                            <Row title="Owner">{short(owner)}</Row>
                            <Row title="Registration fee">Sponsored · 0 CCD</Row>
                        </section>
                        <label>
                            Public metadata
                            <select
                                value={visible ? 'card' : 'bare'}
                                onChange={(e) => setVisible(e.currentTarget.value === 'card')}
                            >
                                <option value="card">Agent Card public URL</option>
                                <option value="bare">No public metadata</option>
                            </select>
                        </label>
                        {visible && (
                            <label>
                                Agent Card URL
                                <input
                                    value={url}
                                    placeholder="https://example.org/agent.json"
                                    onChange={(e) => patch({ url: e.target.value, hash: undefined })}
                                />
                            </label>
                        )}
                        {visible && (
                            <>
                                <small>
                                    Host the JSON at a public HTTPS URL. The registry stores its link. Keep private data
                                    out.
                                </small>
                                <details>
                                    <summary>Pin a card hash</summary>
                                    <label>
                                        SHA-256 of the published JSON
                                        <input
                                            autoComplete="off"
                                            value={setup.hash || ''}
                                            maxLength={64}
                                            onChange={(e) =>
                                                patch({ hash: e.target.value.trim().toLowerCase() || undefined })
                                            }
                                        />
                                    </label>
                                    <small>
                                        Use the hash from build_agent_card. The simulation does not fetch your file.
                                    </small>
                                </details>
                            </>
                        )}
                        {button(
                            'Review sponsored registration',
                            () => {
                                if (visible && setup.hash && !/^[a-f0-9]{64}$/.test(setup.hash))
                                    throw new Error('Use the 64 hexadecimal characters of the SHA-256 hash.');
                                patch({ url: visible ? publicCard(url) : '', hash: visible ? setup.hash : undefined });
                                go('mint');
                            },
                            true
                        )}
                        {jump('Back', 'start')}
                    </>
                );
            case 'mint':
                return (
                    <>
                        <section>
                            <Row title="Owner">{short(owner)}</Row>
                            <Row title="Operation">CIS-8004.register</Row>
                            <Row title="You pay">0 CCD</Row>
                            <small>Public metadata</small>
                            <code>{url || 'None'}</code>
                            {url && (
                                <>
                                    <small>Card SHA-256</small>
                                    <code>{setup.hash || 'No hash supplied'}</code>
                                </>
                            )}
                        </section>
                        <p>
                            The sponsor signs first. The owner then authorizes the registration. There is no owner-paid
                            fallback.
                        </p>
                        {check('I reviewed the public registration details.')}
                        {button(
                            'Simulate sponsored mint',
                            async () => {
                                const next = patch({ token: await reviewMint(owner, url, setup.hash) });
                                await chrome.storage.session.set({ [key]: next });
                                go('payer');
                            },
                            true,
                            !accepted
                        )}
                        {jump('Back', 'identity')}
                    </>
                );
            case 'payer':
                return (
                    <>
                        <p>{record} · Choose a separate account. Your owner keeps the ID.</p>
                        <label>
                            Private name
                            <input value={name} maxLength={40} onChange={(e) => patch({ name: e.target.value })} />
                        </label>
                        <label>
                            Paying account
                            <select
                                value={fresh ? '' : payer}
                                onChange={(e) => patch({ payer: e.target.value, fresh: false })}
                            >
                                <option value="">New disposable test payer</option>
                                {payers.map((p) => (
                                    <option value={p} key={p}>
                                        {short(p)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <small>
                            Existing accounts require approval for each payment. Only an isolated test payer may run
                            automatically.
                        </small>
                        {button(
                            'Review payer',
                            () => {
                                if (!name.trim()) throw new Error('Name your agent first.');
                                if (!payer)
                                    patch({
                                        payer: AccountAddress.fromBuffer(
                                            crypto.getRandomValues(new Uint8Array(32)).buffer
                                        ).address,
                                        fresh: true,
                                    });
                                go('bind');
                            },
                            true
                        )}
                        {button('Create a real Testnet account', create)}
                    </>
                );
            case 'bind':
                return (
                    <>
                        {details}
                        <code>{payer}</code>
                        <p>
                            The new payer proves control. Primary submits setAgentWallet. Binding fees require separate
                            approval if sponsorship is unavailable.
                        </p>
                        {check('I understand both accounts would be publicly linked.')}
                        {button(
                            'Simulate binding',
                            async () => {
                                await reviewBinding(token, owner, payer);
                                await chrome.storage.session.set({ [key]: setup });
                                go('connect');
                            },
                            true,
                            !accepted
                        )}
                        {button('Change payer', () => {
                            patch({ payer: '', fresh: false });
                            go('payer');
                        })}
                    </>
                );
            case 'connect':
                return (
                    <>
                        <p>
                            Install the local companion and start it on this computer. Use a desktop or CLI client with
                            local stdio support.
                        </p>
                        <section>
                            <div className="aw-row">
                                <strong>Agent instructions</strong>
                                <Copy value={instructions} />
                            </div>
                            <details>
                                <summary>Read before copying</summary>
                                <code>{instructions}</code>
                            </details>
                        </section>
                        <p>
                            Paste the instructions into your local agent. Use the trusted companion terminal to pair.
                            Never paste the pairing code in chat.
                        </p>
                        <small>Hosted chats require a remote connector. No public port or tunnel is used here.</small>
                        {!grant && token && payer && !connected && jump('Pair local MCP', 'pair', true)}
                        {!grant && token && payer && connected && button('Set limits', edit, true)}
                    </>
                );
            case 'pair':
                return (
                    <>
                        <p>
                            Enter the single-use code printed by the companion on this computer. It expires in five
                            minutes.
                        </p>
                        <label>
                            Pairing code
                            <input
                                autoComplete="off"
                                inputMode="numeric"
                                maxLength={8}
                                placeholder="8 digits"
                                value={pin}
                                onChange={(e) => setPin(e.target.value)}
                            />
                        </label>
                        {button(
                            'Verify companion',
                            async () => {
                                const s = await send('pair', { pin });
                                setPin('');
                                if (s.grant) {
                                    setSetup({
                                        ...(setup.token === s.grant.token ? setup : { ...start, name: 'Agent wallet' }),
                                        payer: s.grant.payer,
                                        token: s.grant.token,
                                        fresh: s.grant.fresh,
                                    });
                                    setRules(s.grant.rules);
                                    go('home');
                                } else if (payer && token) edit();
                                else go('start');
                            },
                            true,
                            !/^\d{8}$/.test(pin)
                        )}
                        {jump('Connection guide', 'connect')}
                    </>
                );
            case 'limits':
                return (
                    <>
                        <div className="aw-row">
                            <strong>{currency === 'CCD' ? '1 / 2 · CCD' : '2 / 2 · DEMO token'}</strong>
                            <small>{currency === 'CCD' ? '6 decimals' : '2 decimals'}</small>
                        </div>
                        <Caps
                            key={currency}
                            currency={currency}
                            cap={rules.assets[currency]}
                            save={(c) => {
                                setRules({ ...rules, assets: { ...rules.assets, [currency]: c } });
                                if (currency === 'CCD') select('DEMO');
                                else go('rules');
                            }}
                        />
                        {currency === 'DEMO' && button('Back to CCD', () => select('CCD'))}
                    </>
                );
            case 'rules':
                return (
                    <>
                        <label>
                            Payment approval
                            <select
                                value={Number(rules.automatic)}
                                onChange={(e) => setRules({ ...rules, automatic: e.target.value === '1' })}
                            >
                                <option value="0">Ask every time</option>
                                {fresh && <option value="1">Allow automatic sessions</option>}
                            </select>
                        </label>
                        <label>
                            Shopping
                            <select
                                value={rules.merchants ? 'some' : 'all'}
                                onChange={(e) =>
                                    setRules({ ...rules, merchants: e.target.value === 'all' ? null : [] })
                                }
                            >
                                <option value="all">Any eligible x402 merchant</option>
                                <option value="some">Only selected merchants</option>
                            </select>
                        </label>
                        {rules.merchants && (
                            <label>
                                HTTPS origins, comma separated
                                <input
                                    value={list}
                                    placeholder="https://shop.example"
                                    onChange={(e) => setList(e.target.value)}
                                />
                            </label>
                        )}
                        <Deadline change={setDuration} value={duration} />
                        <small>
                            Open shopping lets an agent spend its entire budget with a new merchant. Editing rules ends
                            any active session.
                        </small>
                        {button(
                            'Review permissions',
                            () => {
                                setRules({
                                    ...rules,
                                    merchants: rules.merchants ? list.split(',').map((s) => s.trim()) : null,
                                    expires: expiry(duration),
                                });
                                go('confirm');
                            },
                            true
                        )}
                        {jump('Back', 'limits')}
                    </>
                );
            case 'confirm':
                return (
                    <>
                        {details}
                        <section>
                            {assets.map((a) => (
                                <Row title={`${a} · per / day / lifetime`} key={a}>
                                    {[rules.assets[a].per, rules.assets[a].daily, rules.assets[a].total]
                                        .map((n) => decimal(n, a))
                                        .join(' / ')}{' '}
                                    · {rules.assets[a].count} per day
                                </Row>
                            ))}
                            <Row title="Shopping">{scope(rules)}</Row>
                            <Row title="Expires">{dateText(rules.expires)}</Row>
                        </section>
                        {check(
                            rules.automatic
                                ? 'Allow separately activated automatic sessions.'
                                : 'Ask me before every purchase.'
                        )}
                        {button(
                            'Save permissions',
                            async () => {
                                const profile: Grant = { owner, token, payer, client: client || '', fresh, rules };
                                await send('configure', { profile });
                                select('CCD');
                                go('home');
                            },
                            true,
                            !accepted
                        )}
                        {jump('Back', 'rules')}
                    </>
                );

            case 'home':
                return (
                    <>
                        <section className="aw-hero">
                            <div className="aw-row">
                                <Robot />
                                <strong>{active ? mode : 'Paused'}</strong>
                            </div>
                            <h3>{name}</h3>
                            {record}
                            <code>{client}</code>
                        </section>
                        <Currency value={currency} change={select} />
                        {stats && limit && (
                            <section>
                                <Row title="Test balance">{show(stats.balance, currency)}</Row>
                                <Row title="Today">
                                    {decimal(
                                        stats.date === new Date().toISOString().slice(0, 10) ? stats.today : '0',
                                        currency
                                    )}{' '}
                                    / {show(limit.daily, currency)}
                                </Row>
                                <Row title="Per payment">{show(limit.per, currency)}</Row>
                            </section>
                        )}
                        {pending &&
                            button(
                                pending.status === 'pending' ? 'Review pending payment' : 'Check unresolved payment',
                                () => showOrder(pending),
                                true
                            )}
                        <div className="aw-grid">
                            {jump('Add test funds', 'fund')}
                            {jump('Try a payment', 'shop')}
                            {button('Edit limits', edit)}
                            {jump('Connections', 'access')}
                            {jump('Activity', 'activity')}
                            {button('Refresh inbox', refresh)}
                        </div>
                        {active &&
                            button('Pause and stop signing', async () => {
                                await send('lock');
                            })}
                    </>
                );
            case 'fund':
            case 'shop':
                return (
                    <>
                        <Currency value={currency} change={select} />
                        {view === 'shop' && (
                            <label>
                                Merchant origin
                                <input value={origin} onChange={(e) => setOrigin(e.target.value)} />
                            </label>
                        )}
                        <Amount value={value} label={`Amount · ${currency}`} change={setValue} />
                        <section>
                            <Row title="Payer">{short(payer)}</Row>
                            <Row title="Balance">{show(stats?.balance || '0', currency)}</Row>
                            <Row title="Fee">0 CCD</Row>
                        </section>
                        <small>
                            {view === 'shop'
                                ? 'This is a simulated purchase. No website is contacted.'
                                : 'Test funds do not increase spending limits.'}
                        </small>
                        {button(
                            view === 'shop' ? payLabel : 'Add test funds',
                            async () => {
                                const amount = quantity(value, currency);
                                if (amount === '0') throw new Error('Enter a positive amount.');
                                if (view === 'fund') {
                                    await send('credit', { asset: currency, amount });
                                    go('home');
                                    return;
                                }
                                const order = crypto.randomUUID();
                                const s = await send('try', { asset: currency, amount, order, origin });
                                const o = s.orders.find((x) => x.order === order);
                                if (o) showOrder(o);
                            },
                            true
                        )}
                        {jump('Back', 'home')}
                    </>
                );
            case 'activity':
                return (
                    <>
                        {button('Refresh activity', refresh)}
                        {!connected?.orders.length && <p>No purchases yet.</p>}
                        {connected?.orders.map((o) => (
                            <button type="button" key={o.id} onClick={() => showOrder(o)}>
                                <Row title={o.status}>{show(o.amount, o.asset)}</Row>
                                <small>{o.origin}</small>
                            </button>
                        ))}
                        {jump('Back', 'home')}
                    </>
                );
            case 'review':
            case 'receipt':
                return (
                    selected && (
                        <>
                            <section className="aw-hero">
                                <small>{selected.status.toUpperCase()}</small>
                                <h3>{show(selected.amount, selected.asset)}</h3>
                                <code>{selected.origin}</code>
                            </section>
                            <section>
                                <Row title="Payer">{short(payer)}</Row>
                                <Row title="Order">{short(selected.order)}</Row>
                                <Row title="Fee">Sponsored · 0 CCD</Row>
                                {selected.status === 'pending' && (
                                    <Row title="Expires">{dateText(selected.expires)}</Row>
                                )}
                                {selected.receipt && (
                                    <>
                                        <small>Offline receipt</small>
                                        <code>{selected.receipt}</code>
                                    </>
                                )}
                            </section>
                            {selected.status === 'pending' ? (
                                <>
                                    {button(
                                        `Simulate payment · ${show(selected.amount, selected.asset)}`,
                                        async () => {
                                            const next = await send('approve', { id: selected.id });
                                            const paid = next.orders.find((o) => o.id === selected.id);
                                            if (paid) showOrder(paid);
                                        },
                                        true
                                    )}
                                    {button('Decline', async () => {
                                        await send('decline', { id: selected.id });
                                        go('activity');
                                    })}
                                </>
                            ) : (
                                jump('Done', 'home', true)
                            )}
                            {selected.status === 'held' &&
                                button('Close offline hold and keep debit', async () => {
                                    await send('resolve', { id: selected.id });
                                    go('activity');
                                })}
                        </>
                    )
                );
            case 'access':
                return (
                    <>
                        {details}
                        <section>
                            <Row title="Merchants">{grant && scope(grant.rules)}</Row>
                            <Row title="Access ends">{dateText(grant?.rules.expires || 0)}</Row>
                        </section>
                        {jump('Inspect registry record', 'record')}
                        {jump('While you’re away', 'away')}
                        {jump('Connection instructions', 'connect')}
                        {jump('Revoke access', 'revoke')}
                    </>
                );
            case 'record':
                return (
                    <>
                        {details}
                        <small>Agent Card public URL</small>
                        <code>{url || 'No public metadata'}</code>
                        <p>
                            The local MCP client proves control of its own DID. The simulated registry ID has no public
                            record. The link opens Concordium’s registry in a new tab.
                        </p>
                        {jump('Connections', 'access')}
                    </>
                );
            case 'away':
                return connected?.session ? (
                    <>
                        <section>
                            <Row title="Ends">{dateText(connected.session.until)}</Row>
                            {assets.map((a) => (
                                <Row key={a} title={`${a} remaining`}>
                                    {show(connected.session?.remaining[a] || '0', a)}
                                </Row>
                            ))}
                        </section>
                        <p>The local service can continue while Chrome is closed. Terminate it to stop immediately.</p>
                        {button(
                            'End session',
                            async () => {
                                await send('end');
                                go('home');
                            },
                            true
                        )}
                    </>
                ) : (
                    <>
                        <p>
                            Allow simulated payments when Chrome closes. A restart, pause or manual stop ends this
                            session.
                        </p>
                        {grant?.rules.automatic && active ? (
                            <>
                                <Deadline value={sessionTime} change={setSessionTime} />
                                <div className="aw-grid">
                                    {assets.map((a) => (
                                        <Amount
                                            key={a}
                                            label={`${a} budget`}
                                            value={cap[a]}
                                            change={(v) => setCap({ ...cap, [a]: v })}
                                        />
                                    ))}
                                </div>
                                <small>
                                    Zero excludes an asset. Your normal limits also apply. Access ends{' '}
                                    {dateText(grant.rules.expires)}.
                                </small>
                                {check('Allow payments without asking me first.')}
                                {button(
                                    'Start test session',
                                    async () => {
                                        const max = grant.rules.expires;
                                        const until = expiry(sessionTime);
                                        await send('start', {
                                            remaining: {
                                                CCD: quantity(cap.CCD, 'CCD'),
                                                DEMO: quantity(cap.DEMO, 'DEMO'),
                                            },
                                            until: max ? Math.min(until || max, max) : until,
                                        });
                                        go('home');
                                    },
                                    true,
                                    !accepted
                                )}
                            </>
                        ) : (
                            <>
                                <small>
                                    Requires a fresh test payer, funding and permission for automatic sessions.
                                </small>
                                {button('Edit limits', edit)}
                            </>
                        )}
                    </>
                );
            case 'revoke':
                return (
                    <>
                        {details}
                        <p>
                            Stop all automatic payments. Your history, payer and Agent ID remain. Restart the companion
                            to pair again.
                        </p>
                        {button(
                            'Revoke connection',
                            async () => {
                                await send('revoke');
                                setRules(defaults);
                                setList('');
                                setCap({ CCD: '0', DEMO: '0' });
                                setConnected(undefined);
                                go('start');
                            },
                            true
                        )}
                        {jump('Cancel', 'home')}
                    </>
                );
            default:
                return null;
        }
    }
    return createPortal(
        <dialog className="aw" aria-labelledby="aw-heading" ref={dialog} onCancel={close}>
            <div className="aw-top">
                <span>AGENT WALLET · SIMULATION</span>
                <button type="button" aria-label="Close agent wallet" onClick={close}>
                    ×
                </button>
            </div>
            <h2 id="aw-heading">{view === 'limits' && currency === 'DEMO' ? 'Token limits' : views[view]}</h2>
            {body()}
            {error && <p role="alert">{error}</p>}
            {view !== fallback && view !== 'start' && (
                <button className="aw-return" type="button" disabled={busy} onClick={() => go(fallback)}>
                    {grant ? 'Return to dashboard' : 'Return to setup'}
                </button>
            )}
        </dialog>,
        document.body
    );
}
