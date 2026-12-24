import { createChatController } from './chat-controller.js';
import { initializeChatEvents } from './events/chat-events.js';

export async function render(container, context = {}) {
    if (typeof context.renderLegacyTab !== 'function') {
        throw new Error('Chat benötigt die Plattform-Abhängigkeiten des Anwendungsshells.');
    }
    const dependencies = await context.renderLegacyTab('chat', context);
    if (!dependencies || context.signal?.aborted) return;

    const controller = createChatController({
        ...dependencies,
        root: container,
        signal: context.signal
    });
    context.registerCleanup?.(() => controller.destroy());
    initializeChatEvents({ root: container, controller, signal: controller.signal });
    controller.start();
}