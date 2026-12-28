import { createCredentialFinishHandler } from '../src/background/credential-finish';
import { MessageType, WalletMessage } from '../src/messaging/message';

describe('Web3 ID credential completion', () => {
    const request = new WalletMessage(MessageType.AddWeb3IdCredentialFinish, {});
    const sender = { url: 'https://app.example/' };
    const denied = { success: false, message: 'not allowlisted' } as const;
    const check = jest.fn();
    const finish = jest.fn();
    const handler = createCredentialFinishHandler(check, finish);

    beforeEach(() => {
        check.mockReset();
        finish.mockReset();
    });

    async function invoke(from: chrome.runtime.MessageSender = sender) {
        const respond = jest.fn();
        const result = await new Promise((resolve) => {
            respond.mockImplementation(resolve);
            expect(handler(request, from, respond)).toBe(true);
        });
        expect(respond).toHaveBeenCalledTimes(1);
        return result;
    }

    it('does not start completion until the permission check resolves', async () => {
        let approve: () => void;
        check.mockReturnValue(
            new Promise((resolve) => {
                approve = () => resolve({ run: true });
            })
        );
        const result = invoke();
        expect(check).toHaveBeenCalledWith(request, sender);
        expect(finish).not.toHaveBeenCalled();
        approve!();
        await expect(result).resolves.toEqual({ success: true });
        expect(finish).toHaveBeenCalledTimes(1);
        expect(finish).toHaveBeenCalledWith(request.payload);
    });

    it('does not complete after a lock or revoked permission', async () => {
        check.mockResolvedValue({ run: false, response: denied });
        await expect(invoke()).resolves.toEqual(denied);
        expect(finish).not.toHaveBeenCalled();
    });

    it('fails closed for a missing sender URL or a failed permission lookup', async () => {
        await expect(invoke({})).resolves.toMatchObject({ success: false });
        expect(check).not.toHaveBeenCalled();
        check.mockRejectedValue(new Error('Check failed'));
        await expect(invoke()).resolves.toEqual({ success: false, message: 'Could not verify site permission' });
        expect(finish).not.toHaveBeenCalled();
    });

    it('returns the existing error response on completion failure', async () => {
        check.mockResolvedValue({ run: true });
        finish.mockRejectedValue(new Error('Could not complete'));
        await expect(invoke()).resolves.toEqual({ success: false, message: 'Could not complete' });
        expect(finish).toHaveBeenCalledTimes(1);
    });
});
