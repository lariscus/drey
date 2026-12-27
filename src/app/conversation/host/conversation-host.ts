/**
 * The conversation host in the base (req-938, req-945 B2, ADR-0133): the one panel, under the id `assistant`,
 * that draws every registered conversation — Pia's through the tickets plugin's target, the Assistant's chat through
 * its own — with the base's view, composer and chat list. It always runs; without a conversation it says so.
 *
 * Plain DOM over the plugin API the base hands itself, with the calls only this panel makes added
 * (`ConversationPanelApi`), beside the strips and guests' composer parts.
 */
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import { el } from './dom';
import { DraftStore } from './drafts';
import type { DraftDisk } from './draft-disk';
import { DraftWatch } from './draft-watch';
import { mountPanel, type HeadParts, type PanelHandle } from './panel';
import { ChatPlace } from './place';
import { COMMANDS_SLASH_SOURCE, commandsSlashSource } from './slash';
import { createTargetController } from './targets';
import { usageCardRenderer } from './usage-card';
import { ArrivingWords, WordsWatch } from './words-watch';

/**
 * The base host's panel id (review of req-938, kept by req-945): every "open Pia's chat" names it (the tickets plugin's
 * `revealWidget('assistant')`, its view presets, New concept), and so do the stored dock layouts.
 */
export const CONVERSATION_PANEL = 'assistant';

/**
 * Starts the base host on `api`; the returned function takes it away again. `draftDisk`: where the drafts are kept
 * between starts (D-293); none keeps them in memory.
 */
export function activateConversationHost(api: ConversationPanelApi, parts: ConversationHostParts, draftDisk: DraftDisk | null = null): () => void {
  const targets = createTargetController(api, parts);
  const drafts = new DraftStore(draftDisk);
  // D-293: a turn, a target that comes or goes, a changed note or list: whether a draft may stand on disk is asked again.
  const draftWatch = new DraftWatch(targets, drafts);
  const offVault = api.vault.onChanged(() => drafts.recheckAll());

  const place = new ChatPlace(targets, drafts);

  // The day's conversation is where the host starts; a target that arrives later is taken while nobody began.
  place.start();
  const offTargets = api.conversations.onTargetsChange(() => {
    place.start();
    drafts.recheckAll();
  });
  // A conversation of `conversations.select` (a ticket's chat button, the status card's row): on purpose, so at once.
  const offSelect = api.conversations.onSelect((id, topic, chat) => {
    void place.go({ holder: id, topic, chat });
    api.ui.revealWidget(CONVERSATION_PANEL);
  });

  api.conversations.registerCardRenderer(usageCardRenderer(api));

  // req-784: the chat's commands in the `/` menu — those of the target on screen, for the conversation asked about.
  api.conversations.registerSlashSource(
    commandsSlashSource(api.i18n.t('conversation.slash.commands'), (context) =>
      context.responderId === (targets.active()?.responder ?? targets.activeId())
        ? targets.commands().map((command) => ({ label: command.label, ...(command.description === undefined ? {} : { description: command.description }), run: () => void targets.runCommand(command.id) }))
        : [],
    ),
  );

  // The dock icon reads `attention` on the status tick: bump it only when the answer changed.
  let lastAttention = targets.anyAttention();
  const title = (): string | null => {
    const target = targets.active();
    return target?.tabTitle === undefined ? (target?.label ?? null) : target.tabTitle();
  };
  let lastTitle = title();
  const offStatus = targets.subscribe(() => {
    const attention = targets.anyAttention();
    const now = title();
    if (attention !== lastAttention || now !== lastTitle) {
      lastAttention = attention;
      lastTitle = now;
      api.ui.refreshStatus();
    }
  });

  let panel: PanelHandle | null = null;
  // SDK 1.174: words a conversation puts into its composer (a replayed question); the draft while no panel shows it.
  const arriving = new ArrivingWords({ targets, drafts, write: (text) => (panel === null ? false : (panel.write(text), true)) });
  const words = new WordsWatch(api, parts, (id, text, chat) => arriving.take(id, text, chat));
  const headParts: HeadParts = { title: el('span', 'assistant-head-title'), actions: el('span', 'assistant-head-actions') };
  api.ui.registerWidget({
    id: CONVERSATION_PANEL,
    title: api.i18n.t('conversation.title'),
    icon: 'sparkles',
    defaultDock: 'right',
    defaultOpen: true,
    // More than any neighbour: the composer stands in it too, and beside Search and Tasks the transcript must stay readable.
    defaultFlex: 400,
    order: 10,
    flush: true,
    tabView: true,
    tabTitle: title,
    attention: () => targets.anyAttention(),
    headerTitle: (host) => {
      host.append(headParts.title);
      return () => headParts.title.remove();
    },
    headerActions: (host) => {
      host.append(headParts.actions);
      return () => headParts.actions.remove();
    },
    mount: (body) => {
      panel = mountPanel(body, { api, parts, targets, headParts, drafts, place });
      return () => {
        panel?.cleanup();
        panel = null;
      };
    },
  });

  const offDictate = dictateCommand(api, parts, () => panel);

  return () => {
    offDictate();
    draftWatch.destroy();
    offVault();
    words.destroy();
    arriving.destroy();
    offStatus();
    offSelect();
    offTargets();
    panel?.cleanup();
    panel = null;
    targets.destroy();
  };
}

/** Dictating from anywhere in the window, with a key of the user's choice, while a plugin can listen. */
function dictateCommand(api: ConversationPanelApi, parts: ConversationHostParts, panel: () => PanelHandle | null): () => void {
  let off: (() => void) | null = null;
  const follow = (): void => {
    const ready = parts.dictation()?.ready() === true;
    if (ready && off === null) {
      off = api.commands.register({
        id: 'conversation.dictate',
        label: api.i18n.t('conversation.dictate_command'),
        run: () => {
          api.ui.revealWidget(CONVERSATION_PANEL);
          panel()?.dictate();
        },
      });
    } else if (!ready) {
      off?.();
      off = null;
    }
  };
  follow();
  const offParts = parts.onChange(follow);
  return () => {
    offParts();
    off?.();
  };
}

export { COMMANDS_SLASH_SOURCE };
