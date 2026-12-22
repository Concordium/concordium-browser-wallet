import { LaxNumberEnumValue } from '@concordium/browser-wallet-api-helpers';
import { AccountAddress, CcdAmount, SequenceNumber, Transaction, TransactionExpiry } from '@concordium/web-sdk';
import { MessageType } from '@messaging';
import { walletApi } from '../src/wallet-api/wallet-api';

const sentMessages: { type: MessageType; payload: { accountAddress?: unknown } }[] = [];

jest.mock('@messaging', () => {
    const actual = jest.requireActual('@messaging');
    return {
        ...actual,
        InjectedMessageHandler: class {
            sendMessage(type: MessageType, payload: { accountAddress?: unknown }) {
                sentMessages.push({ type, payload });
                return Promise.resolve({ success: true, result: 'result' });
            }

            handleMessage() {
                return () => {};
            }
        },
    };
});

enum Enum {
    One = 1,
    Two = 2,
}

function increment(arg: LaxNumberEnumValue<Enum>): Enum {
    return arg + 1;
}

test('LaxNumberEnumValue accepts constants', () => {
    expect(increment(1)).toEqual(2);
});

test('LaxNumberEnumValue accepts the enum values', () => {
    expect(increment(Enum.One)).toEqual(2);
});

describe('account address sent to the background', () => {
    const accountBase58 = '4inf4g36xDEQmjxDbbkqeHD2HNg9v7dohXUDH5S9en4Th53kxm';
    const sponsorBase58 = '3ybJ66spZ2xdWF3avgxQb2meouYa7mpvMWNPmUnczU8FoF8cGB';

    const sponsoredTransaction = Transaction.transfer({
        amount: CcdAmount.fromMicroCcd(1n),
        toAddress: AccountAddress.fromBase58(sponsorBase58),
    })
        .addMetadata({
            sender: AccountAddress.fromBase58(accountBase58),
            nonce: SequenceNumber.create(1),
            expiry: TransactionExpiry.futureMinutes(5),
        })
        .addSponsor(AccountAddress.fromBase58(sponsorBase58))
        .build();

    function lastSent(type: MessageType) {
        const message = [...sentMessages].reverse().find((m) => m.type === type);
        return message?.payload.accountAddress;
    }

    beforeEach(() => {
        sentMessages.length = 0;
    });

    test('sendSponsoredTransaction sends a Base58 string when given an AccountAddress object', async () => {
        await walletApi.sendSponsoredTransaction(AccountAddress.fromBase58(accountBase58), sponsoredTransaction);
        expect(lastSent(MessageType.SendSponsoredTransaction)).toEqual(accountBase58);
    });

    test('sendSponsoredTransaction sends a Base58 string when given a Base58 string', async () => {
        await walletApi.sendSponsoredTransaction(accountBase58, sponsoredTransaction);
        expect(lastSent(MessageType.SendSponsoredTransaction)).toEqual(accountBase58);
    });

    test('sendSponsoredTransaction sends the same account as signMessage for an AccountAddress object', async () => {
        const account = AccountAddress.fromBase58(accountBase58);
        await walletApi.signMessage(account, 'message');
        await walletApi.sendSponsoredTransaction(account, sponsoredTransaction);
        expect(lastSent(MessageType.SendSponsoredTransaction)).toEqual(lastSent(MessageType.SignMessage));
    });
});
