export type Asset = 'CCD' | 'DEMO';
export const scale = { CCD: 6, DEMO: 2 };
export type Cap = { per: string; daily: string; total: string; count: number };
export type Policy = { assets: Record<Asset, Cap>; automatic: boolean; merchants: null | string[]; expires: number };
export type Grant = {
    owner: string;
    token: string;
    payer: string;
    client: string;
    fresh: boolean;
    rules: Policy;
    paused?: boolean;
};
type Balance = { balance: string; spent: string; today: string; date: string; count: number };
export interface Order {
    id: string;
    order: string;
    amount: string;
    origin: string;
    asset: Asset;
    status: string;
    receipt?: string;
    expires: number;
}
export interface State {
    client: string;
    epoch: number;
    grant: Grant | null;
    book: Record<Asset, Balance> | null;
    orders: Order[];
    session?: { remaining: Record<Asset, string>; until: number };
}
export const emptyCaps = { per: '0', daily: '0', total: '0', count: 0 };
export const defaults: Policy = {
    assets: { CCD: emptyCaps, DEMO: emptyCaps },
    automatic: false,
    merchants: null,
    expires: 0,
};
export const assets: Asset[] = ['CCD', 'DEMO'];
export function quantity(text: string, asset: Asset) {
    const digits = scale[asset];
    if (!/^(0|[1-9][0-9]{0,19})(\.[0-9]+)?$/.test(text)) throw new Error('Enter a non-negative decimal amount.');
    const [whole, fraction = ''] = text.split('.');
    if (fraction.length > digits) throw new Error('Too many decimal places for this asset.');
    const value = BigInt(whole + fraction.padEnd(digits, '0'));
    if (value > BigInt('18446744073709551615')) throw new Error('Amount out of range.');
    return String(value);
}
export function decimal(amount: string, asset: Asset) {
    const digits = scale[asset];
    const value = amount.padStart(digits + 1, '0');
    return `${value.slice(0, -digits)}.${value.slice(-digits).replace(/0+$/, '').padEnd(2, '0')}`;
}
export function show(amount: string, asset: Asset) {
    return `${decimal(amount, asset)} ${asset}`;
}
export function short(s: string) {
    return s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-7)}` : s;
}
export const instructions = [
    'Connect to my local Concordium Browser Wallet review companion using MCP over stdio.',
    'Use the installed companion directory. Ask me for the path if needed.',
    'Command: node   Arguments: ["<absolute path>/agent-companion/local.cjs", "mcp"]',
    'List the tools and confirm propose_payment, payment_status and cancel_proposal are available.',
    'Do not make a purchase during setup. Never ask for wallet keys, a passcode or a pairing code.',
    'This build simulates x402 payments only. If local stdio is unavailable, stop and explain the limitation.',
].join('\n');

export type Call = (operation: string, args?: Record<string, unknown>) => Promise<State>;
const host = 'com.concordium.agent_review';
const credential = 'agentReviewControlV1';
// The one-use control credential lives only in trusted Chrome session storage. Never copy it into MCP configuration.
export const send: Call = async (op, args = {}) => {
    if (op === 'pair' && !(await chrome.permissions.request({ permissions: ['nativeMessaging'] })))
        throw new Error('Local companion permission declined.');
    const auth = (await chrome.storage.session.get(credential))[credential];
    if (!auth && op !== 'pair') throw new Error('Pair the local companion first.');
    const reply = await chrome.runtime.sendNativeMessage(host, { op, args, auth });
    if (!reply?.result) throw new Error(String(reply?.error || 'Companion unavailable').replace(/_/g, ' '));
    const { auth: key, ...snapshot } = reply.result;
    if (op === 'pair') await chrome.storage.session.set({ [credential]: key });
    if (op === 'revoke') await chrome.storage.session.remove(credential);
    return snapshot;
};
