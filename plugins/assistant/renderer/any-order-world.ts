/* eslint-disable @typescript-eslint/no-restricted-imports -- this spec's world stands in for the app: it hands the plugin the base's real services, as the plugin host does at runtime */
/**
 * D-293: the Assistant's chat (it takes a turn whole), over its real engine (`any-order-main.ts`), and a chat that takes
 * the words (`any-order-relay.ts`) under the base's real controller, composer queue, turn service and drafts, driven at random. The world
 * keeps beside them what must hold: in which chat each word was typed, and which chats have read *Private*.
 */
import { ConversationTurnsService } from '../../../src/app/conversation/conversation-turns.service';
import { ModelConversations } from '../../../src/app/conversation/model/model-conversations';
import { ComposerSender } from '../../../src/app/conversation/host/composer-send';
import { hostParts } from '../../../src/app/conversation/host/composer-fixtures';
import { memoryStorage } from '../../../src/app/conversation/host/draft-storage-fake';
import { chatIdOf, holderOf, isNewKey } from '../../../src/app/conversation/host/draft-key';
import { DraftStore } from '../../../src/app/conversation/host/drafts';
import { DraftWatch } from '../../../src/app/conversation/host/draft-watch';
import { conversationKeyOn } from '../../../src/app/conversation/host/place';
import { createTargetController } from '../../../src/app/conversation/host/targets';
import { fixture } from '../../../src/app/conversation/host/targets-fixture';
import type { ConversationPanelApi } from '../../../src/app/conversation/panel-api';
import type { ConversationComposer, ConversationTarget, ModelConversationSpec, TurnAttachment, TurnRequest } from '../../../shared/plugin-api/renderer';
import type { AdmittedAttachments } from '../../../shared/conversation';
import { assistantMain, type Waiting } from './any-order-main';
import { RELAY, relayMain } from './any-order-relay';
import { askTurnParts } from './assistant-turns';
import { createAssistantShared } from './assistant-shared';
import { createChatTarget, MODEL_CHAT } from './chat-target';
import { AssistantState, type AssistantPorts } from './state';

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const wordsIn = (text: string): string[] => text.match(/<\d+s?>/gu) ?? [];

/** A chat a word was typed in: a named one, or a new one by the number of the move that led there. */
type Label = { readonly holder: string; readonly file: string | null; readonly no: number };

const note = (title: string, at: string): string => `---\nkind: chat\nmodel: m1\nprovider: openai-compat\ntitle: "${title}"\ncreated: "${at}"\nupdated: "${at}"\n---\n`;

/** What the Assistant's composer keeps itself, as far as a message needs it. */
function parts(): ConversationComposer {
  let attached: readonly TurnAttachment[] = [];
  return {
    note: () => null,
    dropNote: () => undefined,
    selection: () => null,
    dropSelection: () => undefined,
    attachments: () => attached,
    attach: (one) => void (attached = [...attached, one]),
    detach: (one) => void (attached = attached.filter((other) => other !== one)),
    taken: (sent) => void (attached = attached.filter((one) => !sent.includes(one))),
  };
}

export async function anyOrderWorld(pick: (n: number) => number) {
  const waiting: Waiting[] = [];
  const labels = new Map<string, Label>();
  const landed = new Map<string, string>();
  const privateChats = new Set<string>();
  const labelKey = (label: Label): string => label.file ?? landed.get(`${label.holder}|${label.no}`) ?? `${label.holder}|${label.no}`;
  const world = {
    wait: (kind: Waiting['kind'], mayHang = false): Promise<void> => new Promise((resolve, reject) => waiting.push({ kind, mayHang, go: resolve, fail: () => reject(new Error('engine away')) })),
    reads: () => pick(3) === 0,
    told: (text: string) => wordsIn(text).slice(-1).forEach((word) => privateChats.add(labelKey(labels.get(word)!))),
  };
  const notes = new Map(['a', 'b', 'c'].map((name, i) => [`chats/2026-12-22-${name}.md`, note(name, `2026-12-22T08:0${i}:00`)]));
  let asking = (): boolean => false;
  const assistant = assistantMain(world, notes, () => asking());
  const relay = relayMain(world);
  const seeded: string[] = [];
  for (const text of ['one', 'two', 'three']) {
    const made = relay.seed(text);
    while (waiting.length === 0) {
      await flush();
    }
    waiting.splice(0).forEach((one) => one.go());
    await made.answer;
    seeded.push(made.file);
  }
  privateChats.clear();
  labels.clear();

  const turns = new ConversationTurnsService();
  turns.useBackend({
    ...assistant.backend,
    conversationAdmit: async (attachments): Promise<AdmittedAttachments> => {
      await world.wait('admit');
      const isPrivate = attachments.some((one) => one.kind === 'file' && one.path.startsWith('private/'));
      return { admitted: attachments.map((one) => ({ ...one, text: 'Body.' }) as TurnAttachment), refused: [], ...(isPrivate ? { private: true as const } : {}) };
    },
  });
  const base = fixture().api;
  const all: ConversationTarget[] = [];
  const api = {
    ...base,
    llm: { enabled: () => true },
    documents: { list: () => [], active: () => null, focus: () => null, get: () => null, onChange: () => () => undefined },
    conversations: { ...base.conversations, turnVaults: async () => ['v1'], startTurn: (id: string, turn: TurnRequest, sink = {}) => turns.start(id, turn, sink, { targets: all }) },
  } as unknown as ConversationPanelApi;
  const models = new ModelConversations({ chats: assistant.chats, turns, llmEnabled: () => true, t: api.i18n.t.bind(api.i18n) });
  const ports = {
    openConversation: (spec: Omit<ModelConversationSpec, 'responder'>) => models.open('assistant', { ...spec, responder: 'assistant' }),
    turnParts: async (request: Parameters<typeof askTurnParts>[1]) => askTurnParts(api, request),
    turnCards: () => [],
    noteDoc: () => null,
    noteBody: async () => 'Body.',
    scratchBody: () => null,
    externalTools: async () => ({ external: false, webSearch: false }),
    listVaults: async () => [],
  } as unknown as AssistantPorts;
  const state = new AssistantState(ports, createAssistantShared(ports));
  asking = () => state.asking();
  all.push(createChatTarget({ api, state, reports: { save: () => undefined }, composer: parts(), unread: { any: () => false, has: () => false, seen: () => undefined, onChange: () => () => undefined }, away: { in: () => null, onChange: () => () => undefined }, today: () => '2026-12-22' }).target);
  all.push(relay.target);

  const targets = createTargetController(api, { ...hostParts(api), targets: () => all });
  const storage = memoryStorage();
  const drafts = new DraftStore({ storage, privacyOf: (id, chat) => (id === RELAY ? relay.privacy(chat) : assistant.privacy(chat)) });
  new DraftWatch(targets, drafts);
  let key = conversationKeyOn(targets);
  const sender = new ComposerSender({ targets, drafts, key: () => key, typed: () => drafts.text(key), setText: (text) => drafts.set(key, text), chips: () => [], changed: () => undefined });
  targets.subscribe(() => {
    key = conversationKeyOn(targets);
    sender.follow();
  });

  /** The label of each move of each target. */
  const moves = new Map<number, Label>();
  const go = (move: () => unknown, file: string | null): void => {
    const before = targets.chat().no;
    const holder = targets.activeId();
    void move();
    const { no } = targets.chat();
    if (targets.activeId() !== holder || no === before) {
      return; // the target stays where its turn runs
    }
    moves.set(no, { holder, file, no });
  };
  const start = (holder: string, newest: string): void => {
    targets.select(holder);
    const { no } = targets.chat();
    moves.set(no, { holder, file: newest, no });
  };
  start(RELAY, seeded[2]!);
  start(MODEL_CHAT, 'chats/2026-12-22-c.md');
  const named = (): string => (targets.activeId() === RELAY ? seeded[pick(3)]! : `chats/2026-12-22-${'abc'[pick(3)]!}.md`);
  let count = 0;
  const mineOf = (word: string): string => `${labels.get(word)?.holder}|${labels.get(word)?.no}`;
  const texts = (): ReadonlyMap<string, string> => (drafts as unknown as { readonly texts: ReadonlyMap<string, string> }).texts;
  return {
    targets, drafts, storage, sender, waiting, flush, go, named, relay,
    settled: async (): Promise<void> => {
      for (let i = 0; i < 12; i++) {
        await flush();
      }
    },
    words: () => count,
    /** Types the next word; `s` marks one typed in a chat that has read Private by then. */
    type: () => {
      const label = moves.get(targets.chat().no);
      if (label === undefined) {
        throw new Error(`${targets.activeId()} went to ${targets.chat().id ?? 'a new chat'} by itself`);
      }
      const word = `<${++count}${privateChats.has(labelKey(label)) ? 's' : ''}>`;
      labels.set(word, label);
      drafts.set(key, `${drafts.text(key)}${word}`);
    },
    send: () => {
      const text = drafts.text(key);
      if (text !== '') {
        drafts.set(key, '');
        sender.submit(text);
      }
    },
    attach: () => sender.attach({ kind: 'file', path: pick(3) === 0 ? 'private/x.md' : 'open/x.md' }),
    stored: () => [...storage.items.values()].join(''),
    /** Every word that is not where it was typed: said in another chat, or in another one's draft. */
    strays: (): string[] => {
      const out: string[] = [];
      // A first message that failed leaves no chat to go on in: sent again it begins another.
      for (const [mine, chat] of [...landed]) {
        const all = `${assistant.said(chat)}${relay.said(chat)}${[...texts()].filter(([key]) => key.endsWith(`|${chat}`)).map(([, text]) => text).join('')}`;
        if (!wordsIn(all).some((word) => mineOf(word) === mine)) {
          landed.delete(mine);
          if (privateChats.has(chat)) {
            privateChats.add(mine);
          }
        }
      }
      const check = (word: string, holder: string, chat: string, where: string): void => {
        const label = labels.get(word);
        if (label === undefined) {
          return;
        }
        const mine = `${label.holder}|${label.no}`;
        if (label.file === null && !landed.has(mine) && !seeded.includes(chat) && !/^chats\/2026-12-22-[abc]\.md$/u.test(chat)) {
          landed.set(mine, chat);
          if (privateChats.has(mine)) {
            privateChats.add(chat);
          }
        }
        if (label.holder !== holder || (label.file ?? landed.get(mine)) !== chat) {
          out.push(`${word} of ${label.file ?? 'a new chat'} is ${where} ${chat}`);
        }
      };
      for (const [files, holder, said] of [[notes, MODEL_CHAT, assistant.said], [relay.chats, RELAY, relay.said]] as const) {
        for (const file of files.keys()) {
          wordsIn(said(file)).forEach((word) => check(word, holder, file, 'said in'));
        }
      }
      for (const [draftKey, text] of texts()) {
        for (const word of wordsIn(text)) {
          if (!isNewKey(draftKey)) {
            check(word, holderOf(draftKey), chatIdOf(draftKey), 'drafted in');
          }
        }
      }
      return out;
    },
    /** Every word there is: said in a chat, or in a draft. */
    kept: (): number[] => {
      const said = [...[...notes.keys()].map(assistant.said), ...[...relay.chats.keys()].map(relay.said)];
      const drafted = [...texts().values()];
      return wordsIn([...said, ...drafted].join(' ')).map((word) => Number.parseInt(word.slice(1), 10)).sort((a, b) => a - b);
    },
  };
}
