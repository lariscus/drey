/**
 * D-293: the other chat of `any-order.spec.ts`, neutral and written to the SDK's contract: a target that takes the
 * words only (`send`, no `sendTurn`) and keeps the chat on screen itself. Its chats open slowly, fail or never do, it
 * may find no store, and a turn may read *Private* before it ends, and then fail. A message for another chat than the
 * open one, or one it did not take, rejects, so the base keeps the words.
 */
import type { ConversationRef, ConversationTarget, ConversationThread } from '../../../shared/plugin-api/renderer';
import type { ConversationPrivacy } from '../../../shared/conversation';
import type { MainWorld } from './any-order-main';

export const RELAY = 'relay.chat';

interface Chat {
  readonly said: string[];
  private: boolean;
}

/** One place on screen: a chat, or a new one named by its token. */
interface Place {
  file: string | null;
  /** A new chat was asked for: a read shows it, never the newest chat instead. */
  begun: boolean;
  /** Resolves once the target went on to another place. */
  readonly left: Promise<void>;
  readonly token: string;
  leave(): void;
}

let places = 0;
function placeOn(file: string | null, begun = false): Place {
  let leave = (): void => undefined;
  const left = new Promise<void>((resolve) => (leave = resolve));
  return { file, begun, left, leave, token: `relay:${++places}` };
}

/** Whether a message for `named` goes to `place`: the chat's id, or the token its new chat was read with. */
const isIn = (place: Place, named: ConversationRef): boolean => named.id === place.file && (named.id !== null || named.newChat === undefined || named.newChat === place.token);

/** The chats in memory and the turns over them; `away`: there is no store to be found. */
function relayStore(world: MainWorld) {
  const chats = new Map<string, Chat>();
  const running = new Set<string>();
  const state = { away: false };
  /** Newest first. */
  const list = (): string[] => (state.away ? [] : [...chats.keys()].reverse());
  /** The words stand in the chat before its turn ends, whether it answers or fails. */
  const turn = async (file: string, text: string): Promise<boolean> => {
    const chat = chats.get(file)!;
    chat.said.push(text);
    running.add(file);
    try {
      if (chat.private || world.reads()) {
        chat.private = true;
        world.told(text);
      }
      await world.wait('turn');
      return true;
    } catch {
      return false;
    } finally {
      running.delete(file);
    }
  };
  /** A first message begins a chat; null: there is no store, so nothing was taken. */
  const begin = (): string | null => {
    if (state.away) {
      return null;
    }
    const file = `relay/${chats.size + 1}.md`;
    chats.set(file, { said: [], private: false });
    return file;
  };
  const takes = (file: string): boolean => !state.away && !running.has(file);
  /** Null: not there, or no store: both read alike. */
  const read = (file: string): Chat | null => (state.away ? null : (chats.get(file) ?? null));
  const privacy = async (file: string): Promise<ConversationPrivacy> => {
    const chat = read(file);
    if (chat !== null) {
      return chat.private ? 'private' : 'open';
    }
    return list().length > 0 && !list().includes(file) ? 'gone' : 'unknown';
  };
  const said = (file: string): string => (chats.get(file)?.said ?? []).join(' ');
  return { chats, state, list, turn, begin, takes, read, privacy, said };
}

export function relayMain(world: MainWorld) {
  const store = relayStore(world);
  let here = placeOn(null);
  /** Failed turns, shown in their own chat until the next message there. */
  const errors = new Set<string>();
  const goTo = (place: Place): Place => {
    here.leave();
    here = place;
    return place;
  };
  const failedLine = { id: 'error', role: 'agent' as const, text: 'engine away' };
  const empty = (place: Place): ConversationThread => ({ id: null, newChat: place.token, title: 'Relay', messages: [] });
  const open = async (file: string, place: Place): Promise<ConversationThread> => {
    try {
      await world.wait('read', true);
      const chat = store.read(file);
      if (chat === null) {
        if (store.list().length === 0 || store.list().includes(file)) {
          throw new Error('not read');
        }
        place.file = null;
        return { ...empty(place), unread: true };
      }
      place.file = file;
      place.begun = false;
      const lines = chat.said.map((text, i) => ({ id: `${i}`, role: 'user' as const, text }));
      return { id: file, title: file, messages: errors.has(file) ? [...lines, failedLine] : lines };
    } catch {
      place.file = file; // still this chat: the next read, and what is sent, are for it
      place.begun = false;
      return { id: file, title: file, messages: [failedLine] };
    }
  };
  const readHere = async (place = here): Promise<ConversationThread> => {
    const file = place.file ?? (place.begun ? undefined : store.list()[0]);
    return file === undefined ? empty(place) : open(file, place);
  };
  /** Once the target left the place, only which chat it is: its read holds up no other. */
  const after = (place: Place): Promise<ConversationThread> =>
    Promise.race([place.left.then(() => ({ id: place.file, title: 'Relay', messages: [] })), ...(place === here ? [readHere(place)] : [])]);
  const send = async (text: string, conversation?: ConversationRef): Promise<ConversationThread> => {
    const at = here;
    if (conversation !== undefined && !isIn(at, conversation)) {
      throw new Error('not the open chat');
    }
    if (at.file !== null) {
      errors.delete(at.file);
    }
    const file = at.file === null ? store.begin() : store.takes(at.file) ? at.file : null;
    if (file === null) {
      throw new Error('not taken');
    }
    const answered = await store.turn(file, text);
    at.file = file; // also when the target went on meanwhile: this place's chat, never the one open now
    at.begun = false;
    if (!answered) {
      errors.add(file);
    }
    return after(at);
  };
  const target: ConversationTarget = {
    id: RELAY,
    label: 'Relay', // i18n-ignore: a spec's words
    stops: true,
    dayTopic: 'general',
    guestParts: true,
    thread: () => readHere(),
    send: (text, options) => send(text, options?.conversation),
    act: () => readHere(),
    newThread: async () => empty(goTo(placeOn(null, true))),
    open: (file) => open(file, goTo(placeOn(file))),
    topic: () => 'general',
    setTopic: () => {
      goTo(placeOn(null));
      return readHere();
    },
  };
  /** A chat that is there before the spec begins. */
  const seed = (text: string): { file: string; answer: Promise<boolean> } => {
    const file = store.begin()!;
    return { file, answer: store.turn(file, text) };
  };
  return { target, state: store.state, chats: store.chats, privacy: store.privacy, said: store.said, seed };
}
