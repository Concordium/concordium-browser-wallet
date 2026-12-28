import { ContentMessageHandler, ExtensionMessageHandler, ExtensionsMessageHandler } from '../src/messaging/handlers';
import { InternalMessageType, MessageType, WalletMessage } from '../src/messaging/message';
import { createMessageTypeFilter } from '../src/messaging/util';

const id = 'test-wallet';
const origin = `chrome-extension://${id}`;
const web = { id, url: 'https://app.example/', origin: 'https://app.example' };
const tab = { id: 1 } as chrome.tabs.Tab;
const listeners = new Set<ExtensionMessageHandler<unknown>>();
const sendMessage = jest.fn().mockResolvedValue(undefined);
const original = globalThis.chrome;

beforeAll(() => {
    Object.assign(globalThis, {
        chrome: {
            runtime: {
                id,
                getURL: (path: string) => origin + path,
                sendMessage,
                onMessage: {
                    addListener: (fn: ExtensionMessageHandler<unknown>) => listeners.add(fn),
                    removeListener: (fn: ExtensionMessageHandler<unknown>) => listeners.delete(fn),
                },
            },
        },
    });
});

afterEach(() => {
    listeners.clear();
    jest.clearAllMocks();
});

afterAll(() => {
    Object.assign(globalThis, { chrome: original });
});

describe('Content message bridge', () => {
    let bridge: ContentMessageHandler;
    beforeAll(() => {
        jest.spyOn(window, 'postMessage').mockImplementation(() => undefined);
        bridge = new ContentMessageHandler();
    });

    afterAll(() => {
        jest.restoreAllMocks();
    });

    function post(data: unknown, source: Window | null = window) {
        window.dispatchEvent(new MessageEvent('message', { data, source }));
    }

    it('forwards the current window’s public requests and preserves correlation', async () => {
        const request = new WalletMessage(MessageType.GetSelectedChain);
        post(request);
        expect(sendMessage).toHaveBeenCalledTimes(1);
        expect(sendMessage).toHaveBeenCalledWith(request);
        await Promise.resolve();
        expect(window.postMessage).toHaveBeenCalledWith(
            expect.objectContaining({ correlationId: request.correlationId })
        );
    });

    it('rejects internal, unknown, incomplete and foreign window messages', () => {
        const request = new WalletMessage(MessageType.GetSelectedChain);
        post(new WalletMessage(InternalMessageType.SetViewSize));
        post({ ...request, messageType: 'unknown' });
        post({ ...request, correlationId: '' });
        post({ messageType: MessageType.GetSelectedChain });
        post(null);
        post(request, null);
        expect(sendMessage).not.toHaveBeenCalled();
    });

    it('keeps content script initialization separate from the page bridge', async () => {
        await bridge.sendInitEvent();
        expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ messageType: InternalMessageType.Init }));
    });
});

describe('Shared background and popup listeners', () => {
    const handlers = new ExtensionsMessageHandler({ get: async () => ({}) }, { get: async () => undefined });
    const internal = new WalletMessage(InternalMessageType.SetViewSize);
    const filter = createMessageTypeFilter(internal.messageType);
    const respond = jest.fn();
    const deliver = (sender: chrome.runtime.MessageSender, msg = internal) =>
        Array.from(listeners).map((listener) => listener(msg, sender, respond));

    it.each([
        { url: `${origin}/popup.html` },
        { url: `${origin}/popup.html#fullscreen`, tab },
        { url: `${origin}/popup.html?spawned`, tab },
        { url: `${origin}/background.js` },
    ])('accepts the wallet context at $url and preserves async replies', (context) => {
        const handler = jest.fn(() => true as const);
        const unsubscribe = handlers.handleMessage(filter, handler);
        const sender = { id, origin, ...context };
        expect(deliver(sender)).toEqual([true]);
        expect(handler).toHaveBeenCalledWith(internal, sender, respond);
        unsubscribe();
        expect(listeners.size).toBe(0);
    });

    it('lets a fullscreen wallet tab reopen the popup through the ordinary listener', () => {
        const openPopup = jest.fn();
        handlers.handleMessage(createMessageTypeFilter(InternalMessageType.OpenPopup), openPopup);
        const fullscreen = { id, origin, url: `${origin}/popup.html?navTo=home#fullscreen`, tab };
        const request = new WalletMessage(InternalMessageType.OpenPopup);
        deliver(fullscreen, request);
        expect(openPopup).toHaveBeenCalledWith(request, fullscreen, respond);
    });

    it('requires matching extension identity and context even without a tab', () => {
        const handler = jest.fn();
        handlers.handleMessage(filter, handler);
        deliver(web);
        deliver({ ...web, tab });
        deliver({ id });
        deliver({ id: 'other', url: `${origin}/popup.html` });
        deliver({ id, url: `${origin}.other/popup.html` });
        deliver({ id, url: `${origin}/popup.html`, origin: 'null' });
        expect(handler).not.toHaveBeenCalled();
        expect(respond).not.toHaveBeenCalled();
    });

    it('does not consume a one-shot listener on rejection', () => {
        const handler = jest.fn();
        handlers.handleOnce(filter, handler);
        deliver(web);
        expect(handler).not.toHaveBeenCalled();
        const wallet = { id, url: `${origin}/popup.html`, tab };
        deliver(wallet);
        deliver(wallet);
        expect(handler).toHaveBeenCalledTimes(1);
        expect(listeners.size).toBe(0);
    });

    it('keeps public API messages available to the wallet content script', () => {
        const handler = jest.fn();
        const request = new WalletMessage(MessageType.GetSelectedChain);
        handlers.handleMessage(createMessageTypeFilter(request.messageType), handler);
        deliver({ ...web, id: 'other' }, request);
        expect(handler).not.toHaveBeenCalled();
        deliver(web, request);
        expect(handler).toHaveBeenCalledWith(request, web, respond);
    });
});
