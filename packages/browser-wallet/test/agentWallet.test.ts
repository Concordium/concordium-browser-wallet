import { execFileSync } from 'child_process';
import path from 'path';
import { Buffer } from 'buffer';
import { AccountAddress, ConcordiumGRPCClient, ReturnValue } from '@concordium/web-sdk';
import { decimal, quantity } from '../src/popup/popupX/pages/AgentWallet/model';
import {
    mintRequest,
    officialRegistry,
    parseNonce,
    payerMessage,
    publicCard,
    registeredToken,
    registrationBytes,
    finalizedBinding,
    prepareBinding,
} from '../src/popup/popupX/pages/AgentWallet/registry';

const owner = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
const payer = AccountAddress.fromBuffer(new Uint8Array(32).fill(3).buffer);
const card = { url: 'https://atlas.example/agent.json' };
const token = '080314000000000000';
const bytes = '01'.repeat(32);
const wallet = `01${bytes}`;

describe('Agent Wallet review', () => {
    test('exact CCD and PLT precision, including the uint64 boundary', () => {
        expect(quantity('0.000001', 'CCD')).toBe('1');
        expect(quantity('0.01', 'DEMO')).toBe('1');
        expect(decimal('100000', 'CCD')).toBe('0.10');
        expect(quantity('184467440737095516.15', 'DEMO')).toBe('18446744073709551615');
        for (const bad of ['1e3', '-1', '1.001', '184467440737095516.16', '0x02'])
            expect(() => quantity(bad, 'DEMO')).toThrow();
    });
    test('only the public card enters the owner-sponsored operation', () => {
        for (const url of [
            'http://agent.example',
            'https://localhost',
            'https://name:secret@shop.example',
            'https://shop.example/?pin=1',
        ])
            expect(() => publicCard(url)).toThrow();
        expect(registrationBytes()).toBe('00000000000000');
        expect(registrationBytes({ ...card, hash: bytes })).toBe(
            `${registrationBytes(card).slice(0, -12)}01${bytes}0000000000`
        );
        expect(() => registrationBytes({ ...card, hash: 'bad' })).toThrow();
        const payload = mintRequest(officialRegistry, owner, 4, card);
        expect(payload).toEqual({
            genesisHash: officialRegistry.genesis,
            sender: owner.address,
            nonce: 4,
            payload: {
                header: { executionEnergyAmount: 30000 },
                payload: {
                    address: { index: 10082, subindex: 0 },
                    type: 'update',
                    amount: 0,
                    receiveName: 'CIS-8004.register',
                    message: '012000000068747470733a2f2f61746c61732e6578616d706c652f6167656e742e6a736f6e000000000000',
                },
            },
        });
        expect(() => mintRequest(officialRegistry, owner, 0)).toThrow();
        const events = [`f0${token}${bytes}`, `f5${token}${wallet}`];
        expect(registeredToken(events, owner)).toEqual(BigInt(5123));
        expect(() => registeredToken(events, payer)).toThrow();
        expect(() => registeredToken(events.slice(0, 1), owner)).toThrow();
        expect(() => registeredToken([...events, ...events], owner)).toThrow();
    });
    test('binding matches the Agent OS Protocol rotation vector and rejects aliases', () => {
        const binding = {
            registry: officialRegistry,
            owner,
            payer,
            token: BigInt(5123),
            deadline: BigInt(1798450600000),
            nonce: BigInt(7),
        };
        const message = payerMessage(binding);
        expect(message).toHaveLength(162);
        expect(message.toString('hex')).toEqual(
            `4349532d383030342f76312f7365744167656e7457616c6c6574${token.slice(2)}${bytes}${'03'.repeat(
                32
            )}0700000000000000405802bca201000062270000000000000000000000000000${officialRegistry.genesis}`
        );
        const alias = AccountAddress.fromBuffer(Uint8Array.from([...new Uint8Array(29).fill(1), 2, 3, 4]).buffer);
        expect(() => payerMessage({ ...binding, payer: alias })).toThrow();
        const tagged = Buffer.from('010700000000000000', 'hex');
        expect(parseNonce(tagged, 'tagged')).toBe(BigInt(7));
        expect(parseNonce(tagged.subarray(1), 'raw')).toBe(BigInt(7));
        expect(() => parseNonce(tagged, 'raw')).toThrow();
        expect(() => parseNonce(tagged.subarray(1), 'tagged')).toThrow();
    });
    test('read only from a pinned instance at one finalized block and reject stale ownership before signing', async () => {
        const reads: Record<string, string> = {
            'CIS-8004.agentOf': `${token + bytes}000000${wallet}${'00'.repeat(11)}`,
            'CIS-8004.getAgentWallet': wallet,
            'CIS-8004.getAgentWalletNonce': '010700000000000000',
        };
        const client = {
            getConsensusStatus: async () => ({ genesisBlock: officialRegistry.genesis, lastFinalizedBlock: 'block' }),
            getInstanceInfo: async () => ({ sourceModule: officialRegistry.module }),
            invokeContract: async ({ method }: { method: { toString: () => string } }, block: string) => {
                expect(block).toBe('block');
                return { tag: 'success', returnValue: ReturnValue.fromHexString(reads[method.toString()]) };
            },
        } as unknown as ConcordiumGRPCClient;
        expect(await finalizedBinding(client, officialRegistry, BigInt(5123))).toEqual({
            owner: owner.address,
            payer: owner.address,
            nonce: BigInt(7),
            block: 'block',
        });
        const sign = jest.fn();
        await expect(prepareBinding(client, officialRegistry, BigInt(5123), payer, owner, sign)).rejects.toThrow();
        expect(sign).not.toHaveBeenCalled();
        reads['CIS-8004.getAgentWallet'] = '00';
        await expect(finalizedBinding(client, officialRegistry, BigInt(5123))).rejects.toThrow();
    });
    test('policy, concurrency, authorization, replay, lost receipts and restart', () => {
        expect(
            execFileSync(process.execPath, [path.resolve(__dirname, '../agent-companion/verify.cjs')], {
                encoding: 'utf8',
            })
        ).toContain('policy ok');
    });
    test('MCP stdio and native frames exercise separate processes and both SDK transfer types', () => {
        expect(
            execFileSync(process.execPath, [path.resolve(__dirname, '../agent-companion/transport.cjs')], {
                encoding: 'utf8',
                timeout: 50000,
            })
        ).toContain('stdio and native ok');
    }, 60000);
});
