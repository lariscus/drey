import type { DreyPluginApi, PluginDescriptorForRenderer, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { activateConversationHost, type ConversationHostParts, type DraftDisk } from '../conversation';
import type { PanelWiringService } from './panel-wiring.service';

/** The host's id as the plugin host keeps it (its panel keeps the id `assistant`, which every stored layout names). */
export const CONVERSATION_HOST_ID = 'conversation';

/**
 * req-938, req-945 B2: the base's conversation host, always running, activated through the plugin host like a plugin's renderer, so it
 * gets a `DreyPluginApi` and its contributions are taken away the same way. Not a plugin: it is not listed in
 * Settings, has no main side and no stylesheet of its own (its rules are the base's `conversation-host.css`).
 */
export const CONVERSATION_HOST_DESCRIPTOR: PluginDescriptorForRenderer = {
  id: CONVERSATION_HOST_ID,
  name: 'Conversation',
  version: '1.0.0',
  status: 'active',
  manifest: {
    id: CONVERSATION_HOST_ID,
    name: 'Conversation',
    version: '1.0.0',
    apiVersion: 1,
    renderer: 'builtin',
  },
  builtin: true,
};

/**
 * The host as a renderer module: `activate` starts it, `deactivate` takes it away. `wiring` adds the panel's own calls to
 * the plugin interface; `parts` is the base's own read, not the SDK's; `drafts`, where the composer's drafts outlive the
 * window (D-293).
 */
export function conversationHostModule(wiring: Pick<PanelWiringService, 'open'>, parts: ConversationHostParts, drafts: DraftDisk | null = null): PluginRendererModule {
  let stop: (() => void) | null = null;
  return {
    activate(api: DreyPluginApi): void {
      const panel = wiring.open(api);
      try {
        const stopHost = activateConversationHost(panel.api, parts, drafts);
        stop = () => {
          stopHost();
          panel.dispose();
        };
      } catch (error) {
        panel.dispose();
        throw error;
      }
    },
    deactivate(): void {
      stop?.();
      stop = null;
    },
  };
}
