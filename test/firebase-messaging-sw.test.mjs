import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const serviceWorkerSource = await readFile(new URL('../firebase-messaging-sw.js', import.meta.url), 'utf8');

async function createServiceWorkerHarness() {
    const listeners = new Map();
    let backgroundMessageHandler;
    let shownNotification;
    let openedUrl = '';
    const client = {
        url: 'https://masterx185.github.io/huette-dangstetten/',
        focus: async () => client,
        navigate: async url => {
            openedUrl = url;
            client.url = url;
            return client;
        }
    };
    const clients = {
        matchAll: async () => [client],
        openWindow: async url => {
            openedUrl = url;
            return client;
        }
    };
    const self = {
        registration: {
            scope: 'https://masterx185.github.io/huette-dangstetten/',
            showNotification: async (title, options) => {
                shownNotification = { title, ...options };
            }
        },
        location: { origin: 'https://masterx185.github.io' },
        addEventListener: (name, handler) => listeners.set(name, handler),
        skipWaiting: async () => {},
        clients
    };
    const context = {
        URL,
        Set,
        Promise,
        console,
        clients,
        self,
        importScripts: () => {},
        firebase: {
            initializeApp: () => {},
            messaging: () => ({
                onBackgroundMessage: handler => {
                    backgroundMessageHandler = handler;
                }
            })
        }
    };
    vm.runInNewContext(serviceWorkerSource, context, { filename: 'firebase-messaging-sw.js' });

    return {
        async showPush(data) {
            await backgroundMessageHandler({ data });
            return shownNotification;
        },
        async clickNotification(notification, action) {
            let clickWork;
            listeners.get('notificationclick')({
                notification: { data: notification.data, close: () => {} },
                action,
                waitUntil: promise => { clickWork = promise; }
            });
            await clickWork;
            return openedUrl;
        }
    };
}

test('browser chat push buttons open the requested room and mark it read', async () => {
    const worker = await createServiceWorkerHarness();
    const notification = await worker.showPush({
        type: 'chat',
        roomId: 'dm_alice@example.com_bob@example.com',
        url: 'https://huette-dangstetten.vercel.app/?tab=chat&roomId=global'
    });

    assert.deepEqual(Array.from(notification.actions, ({ action, title }) => ({ action, title })), [
        { action: 'open', title: 'Chat öffnen' },
        { action: 'read', title: 'Als gelesen markieren' }
    ]);
    assert.equal(
        await worker.clickNotification(notification, 'read'),
        'https://masterx185.github.io/huette-dangstetten/?tab=chat&roomId=dm_alice%40example.com_bob%40example.com&notificationAction=read'
    );
});

test('browser invitation and call push buttons preserve their selected action', async () => {
    const worker = await createServiceWorkerHarness();
    const invitation = await worker.showPush({
        type: 'invitations',
        invitationId: 'invite-42',
        url: 'https://huette-dangstetten.vercel.app/?tab=invite&invitationId=invite-42'
    });
    assert.equal(
        await worker.clickNotification(invitation, 'rsvp_no'),
        'https://masterx185.github.io/huette-dangstetten/?tab=invite&invitationId=invite-42&rsvp_inv=invite-42&rsvp_status=no'
    );

    const call = await worker.showPush({
        type: 'calls',
        callId: 'call-42',
        url: 'https://huette-dangstetten.vercel.app/?tab=chat&roomId=dm_alice_bob'
    });
    assert.equal(
        await worker.clickNotification(call, 'answer'),
        'https://masterx185.github.io/huette-dangstetten/?tab=chat&roomId=dm_alice_bob&callAction=answer&callId=call-42'
    );
});
