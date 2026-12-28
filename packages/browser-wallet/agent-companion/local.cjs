#!/usr/bin/env node
// One local install. Chrome and the MCP client start separate, short-lived transports.
// The independent service owns the policy journal. It never takes a wallet key.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { service } = require('./service.cjs');
const { requireThat } = require('./policy.cjs');
const home = path.join(os.homedir(), '.concordium-agent-review');
const windows = process.platform === 'win32';
const pipe = windows
    ? '\\\\.\\pipe\\concordium-review-' + crypto.createHash('sha256').update(home).digest('hex').slice(0, 24)
    : path.join(home, 'agent.sock');
const keyPath = path.join(home, 'client.pem');
const limit = 32768;
const name = 'com.concordium.agent_review';
const instructions = 'Only simulated purchases. No private keys, passcodes, identity proofs or raw transactions.';
const tools = [
    {
        name: 'propose_payment',
        description:
            'Propose an offline x402 test purchase. Amount in atomic units. CCD has 6 decimals, DEMO has 2. Reuse the order ID on retry.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                order: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' },
                origin: { type: 'string', maxLength: 255 },
                asset: { type: 'string', enum: ['CCD', 'DEMO'] },
                amount: { type: 'string', pattern: '^[1-9][0-9]{0,19}$' },
            },
            required: ['order', 'origin', 'asset', 'amount'],
        },
    },
    ...['payment_status', 'cancel_proposal'].map((method) => ({
        name: method,
        description:
            method === 'payment_status' ? 'Read your simulated order status.' : 'Cancel your unsigned proposal.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: { id: { type: 'string', maxLength: 40 } },
            required: ['id'],
        },
    })),
];
function base58(bytes) {
    const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let value = BigInt('0x' + bytes.toString('hex')),
        output = '';
    while (value) {
        output = alphabet[Number(value % 58n)] + output;
        value /= 58n;
    }
    return output;
}
function identity() {
    const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
    const publicKey = crypto.createPublicKey(privateKey);
    const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
    return { privateKey, publicKey, did: 'did:key:z' + base58(Buffer.concat([Buffer.from([237, 1]), raw])) };
}
function safeError(error) {
    return /^[a-z_]{1,48}$/.test(error.message) ? error.message : 'companion_unavailable';
}
function journal() {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(home, 'orders.sqlite'));
    db.exec(
        'PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, value TEXT NOT NULL)'
    );
    const read = db.prepare('SELECT value FROM journal WHERE id=1');
    const write = db.prepare('INSERT OR REPLACE INTO journal VALUES (1,?)');
    return { load: () => JSON.parse(read.get()?.value || 'null'), save: (s) => write.run(JSON.stringify(s)) };
}
function start(open = journal) {
    if (!windows) process.umask(0o077);
    fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const stats = fs.lstatSync(home);
    requireThat(
        stats.isDirectory() && (windows || (!(stats.mode & 0o077) && stats.uid === process.getuid())),
        'private_directory_required'
    );
    if (!fs.existsSync(keyPath)) {
        const key = crypto.generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' });
        fs.writeFileSync(keyPath, key, { flag: 'wx', mode: 0o600 });
    }
    const { publicKey, did } = identity();
    const server = net.createServer();
    server.on('error', () => {
        console.error('Local service unavailable or already running.');
        process.exitCode = 1;
    });
    // Bind before opening the journal. A second service must never become a second writer.
    server.listen(pipe, () => {
        const shutdown = () => server.close(() => process.exit(0));
        process.once('SIGTERM', shutdown);
        process.once('SIGINT', shutdown);
        const app = service({
            client: did,
            ...open(),
        });
        console.error('Offline review only. Enter this once in the wallet within five minutes: ' + app.pin);
        console.error('Local MCP client: ' + did);
        console.error('Press Ctrl+C to stop all sessions.');
        server.on('connection', (socket) => {
            socket.setTimeout(10000, () => socket.destroy());
            socket.on('error', () => socket.destroy());
            const nonce = crypto.randomBytes(32).toString('hex');
            socket.write(nonce + '\n');
            let input = '',
                used = false;
            socket.setEncoding('utf8');
            socket.on('data', async (chunk) => {
                if (used) return;
                input += chunk;
                if (input.length > limit) {
                    socket.destroy();
                    return;
                }
                if (!input.includes('\n')) return;
                used = true;
                try {
                    const { request, proof } = JSON.parse(input);
                    if (request.role === 'agent') {
                        requireThat(
                            crypto.verify(
                                null,
                                Buffer.from(nonce + JSON.stringify(request)),
                                publicKey,
                                Buffer.from(proof, 'base64')
                            ),
                            'invalid_client'
                        );
                    }
                    const result = await app.dispatch(request);
                    socket.end(JSON.stringify({ result }));
                } catch (e) {
                    socket.end(JSON.stringify({ error: safeError(e) }));
                }
            });
        });
    });
}
function call(request) {
    return new Promise((resolve, reject) => {
        const socket = net.connect(pipe);
        socket.setEncoding('utf8');
        socket.setTimeout(20000, () => socket.destroy(new Error('timeout')));
        let input = '',
            sent = false;
        socket.on('error', reject);
        socket.on('data', (chunk) => {
            input += chunk;
            if (input.length > 128 * 1024) {
                socket.destroy(new Error('response_limit'));
                return;
            }
            if (!sent && input.includes('\n')) {
                try {
                    const nonce = input.trim();
                    requireThat(/^[a-f0-9]{64}$/.test(nonce), 'invalid_challenge');
                    sent = true;
                    input = '';
                    const proof =
                        request.role === 'agent'
                            ? crypto
                                  .sign(null, Buffer.from(nonce + JSON.stringify(request)), identity().privateKey)
                                  .toString('base64')
                            : undefined;
                    socket.write(JSON.stringify({ request, proof }) + '\n');
                } catch (e) {
                    socket.destroy(e);
                }
            }
        });
        socket.on('end', () => {
            try {
                resolve(JSON.parse(input));
            } catch {
                reject(new Error('companion_unavailable'));
            }
        });
    });
}
async function mcp() {
    let active = false,
        initialized = false;
    const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');
    async function line(raw) {
        let id = null;
        try {
            const msg = JSON.parse(raw);
            id = msg.id ?? null;
            const { method, params } = msg;
            requireThat(msg.jsonrpc === '2.0' && typeof method === 'string', 'invalid_request');
            if (id === null) {
                if (method === 'notifications/initialized' && initialized) active = true;
                return;
            }
            const ok = (result) => out({ jsonrpc: '2.0', id, result });
            if (method === 'ping') return ok({});
            if (method === 'initialize' && !initialized) {
                initialized = true;
                const supported = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
                return ok({
                    protocolVersion: supported.includes(params?.protocolVersion)
                        ? params.protocolVersion
                        : supported.at(-1),
                    serverInfo: { name: 'concordium-wallet-review', version: '0.1.0' },
                    capabilities: { tools: {} },
                    instructions,
                });
            }
            requireThat(active, 'initialize_first');
            if (method === 'tools/list') return ok({ tools });
            if (method !== 'tools/call')
                return out({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method' } });
            requireThat(
                tools.some((t) => t.name === params?.name),
                'unknown_tool'
            );
            try {
                const { result, error } = await call({ role: 'agent', op: params.name, args: params.arguments });
                return ok({
                    isError: Boolean(error),
                    content: [{ type: 'text', text: JSON.stringify(error ? { error } : result) }],
                });
            } catch {
                return ok({ isError: true, content: [{ type: 'text', text: 'Local companion unavailable' }] });
            }
        } catch (e) {
            out({
                jsonrpc: '2.0',
                id,
                error: { code: e instanceof SyntaxError ? -32700 : -32602, message: safeError(e) },
            });
        }
    }
    let pending = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
        pending += chunk;
        let i = pending.indexOf('\n');
        while (i >= 0) {
            requireThat(i <= limit, 'message_limit');
            await line(pending.slice(0, i));
            pending = pending.slice(i + 1);
            i = pending.indexOf('\n');
        }
        requireThat(pending.length <= limit, 'message_limit');
    }
}
async function native(origin) {
    requireThat(/^chrome-extension:\/\/[a-p]{32}\/$/.test(origin), 'invalid_origin');
    let data = Buffer.alloc(0);
    for await (const chunk of process.stdin) {
        data = Buffer.concat([data, chunk]);
        if (data.length < 4) continue;
        const size = data.readUInt32LE();
        requireThat(size <= limit && data.length <= size + 4, 'invalid_frame');
        if (data.length === size + 4) {
            let response;
            try {
                const { op, args, auth } = JSON.parse(data.subarray(4).toString('utf8'));
                response = await call({ role: 'wallet', op, args, auth });
            } catch {
                response = { error: 'companion_unavailable' };
            }
            const payload = Buffer.from(JSON.stringify(response)),
                prefix = Buffer.alloc(4);
            prefix.writeUInt32LE(payload.length);
            process.stdout.write(Buffer.concat([prefix, payload]));
            return;
        }
    }
}
async function main(mode, arg) {
    if (!windows) process.umask(0o077);
    if (mode === 'start') return start();
    if (mode === 'mcp') return mcp();
    if (mode === 'manifest') {
        requireThat(/^[a-p]{32}$/.test(arg), 'invalid_id');
        console.log(
            JSON.stringify(
                {
                    name,
                    description: 'Concordium local agent review',
                    path: windows ? path.join(__dirname, 'native.exe') : __filename,
                    type: 'stdio',
                    allowed_origins: ['chrome-extension://' + arg + '/'],
                },
                null,
                2
            )
        );
        return;
    }
    return native(mode);
}
module.exports = { start };
if (require.main === module)
    main(...process.argv.slice(2)).catch((e) => {
        console.error(safeError(e));
        process.exitCode = 1;
    });
