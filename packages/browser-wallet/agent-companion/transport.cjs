// Drive real MCP stdio and Chrome frames using a disposable home directory.
// CI's Node 18 can exercise the transports using a volatile journal. Node 22.16+ also checks SQLite.
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createInterface } = require('node:readline');
const { profile, example } = require('./verify.cjs');
const host = require.resolve('./local.cjs');
const origin = 'chrome-extension://' + 'a'.repeat(32) + '/';
const modern = Number(process.versions.node.split('.')[0]) >= 22;
async function run() {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const launch = (args) => spawn(process.execPath, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    function wallet(op, args = {}, auth) {
        const payload = Buffer.from(JSON.stringify({ op, args, auth }));
        const size = Buffer.alloc(4);
        size.writeUInt32LE(payload.length);
        const result = spawnSync(process.execPath, [host, origin], {
            env,
            input: Buffer.concat([size, payload]),
            timeout: 12000,
        });
        assert.equal(result.status, 0);
        assert.equal(result.stdout.readUInt32LE(), result.stdout.length - 4);
        const data = JSON.parse(result.stdout.subarray(4));
        if (data.error) throw Error(data.error);
        return data.result;
    }
    let daemon, mcp;
    const stop = async () => {
        if (daemon && daemon.exitCode === null && daemon.signalCode === null) {
            const done = once(daemon, 'exit');
            daemon.kill();
            await done;
        }
    };
    async function pair() {
        daemon = launch(
            modern
                ? [host, 'start']
                : ['-e', 'require(process.argv[1]).start(()=>({load:()=>null, save:()=>{}}))', host]
        );
        const lines = createInterface({ input: daemon.stderr });
        for await (const line of lines) {
            if (line.includes('Enter this once')) return wallet('pair', { pin: line.split(' ').pop() });
        }
        throw Error('No pairing code from local service');
    }
    try {
        let { auth, epoch, client } = await pair();
        const configure = wallet('configure', { epoch, profile: { ...profile, client } }, auth);
        epoch = configure.epoch;
        for (const asset of ['CCD', 'DEMO']) wallet('credit', { epoch, asset, amount: '10' }, auth);
        mcp = launch([host, 'mcp']);
        const lines = createInterface({ input: mcp.stdout })[Symbol.asyncIterator]();
        let i = 0;
        async function rpc(method, params = {}, notify = false) {
            mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id: notify ? undefined : ++i }) + '\n');
            if (notify) return;
            const msg = JSON.parse((await lines.next()).value);
            assert.equal(msg.id, i);
            assert(!msg.error);
            return msg.result;
        }
        const tool = async (name, args) =>
            JSON.parse((await rpc('tools/call', { name, arguments: args })).content[0].text);
        assert.equal(
            (
                await rpc('initialize', {
                    protocolVersion: '2025-06-18',
                    clientInfo: { name: 'review', version: '1' },
                    capabilities: {},
                })
            ).protocolVersion,
            '2025-06-18'
        );
        await rpc('notifications/initialized', {}, true);
        assert.deepEqual(
            (await rpc('tools/list')).tools.map((t) => t.name),
            ['propose_payment', 'payment_status', 'cancel_proposal']
        );
        const manual = await tool('propose_payment', example);
        assert.equal(manual.status, 'pending');
        assert.equal((await tool('cancel_proposal', { id: manual.id })).status, 'cancelled');
        wallet('start', { epoch, until: 0, remaining: { CCD: '5', DEMO: '5' } }, auth);
        for (const asset of ['CCD', 'DEMO']) {
            const order = { ...example, order: asset, asset };
            const result = await tool('propose_payment', order);
            assert.equal(result.status, 'simulated');
            assert.match(result.receipt, /^[0-9a-f]{64}$/);
            assert.deepEqual(await tool('payment_status', { id: result.id }), result);
            assert.deepEqual(await tool('propose_payment', order), result);
            assert.equal(wallet('status', {}, auth).book[asset].spent, '5');
        }
        await stop();
        const after = await pair();
        assert(!after.session);
        if (modern) {
            assert(after.grant.paused);
            assert.equal(after.book.CCD.spent, '5');
            assert.equal(after.book.DEMO.spent, '5');
        }
        assert.throws(() => wallet('status', {}, auth), /unpaired/);
        console.log('stdio and native ok');
    } finally {
        mcp?.kill();
        await stop();
        fs.rmSync(home, { recursive: true, force: true });
    }
}
run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
