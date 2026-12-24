/** Specs' stand-in for what the target controller reads: two targets (Mission Control's, and Pia's that can call him), the registry of targets and the vaults a turn reaches. */
import type { ContextDraft, ConversationTarget, ConversationThread } from '../../../../shared/plugin-api/renderer';
import { i18n } from '../../../../shared/i18n';
import type { ConversationPanelApi } from '../panel-api';
import { targetTurns } from './turn-fake';

export const thread = (title: string): ConversationThread => ({ id: title, title, messages: [] });

export function fixture() {
  const sent: string[] = [];
  const threadListeners = new Set<() => void>();
  const options: ({ context?: string; vaults?: readonly string[] } | undefined)[] = [];
  const backendCalls: { method: string; payload: unknown }[] = [];
  const drafts: ContextDraft[] = [];
  const ran: string[] = [];
  let title = 'Chat'; // i18n-ignore: a spec's words
  let dismissed = 0;
  let dismissGate: Promise<void> = Promise.resolve();
  const messageActs: string[] = [];
  const target: ConversationTarget = {
    id: 't.mc',
    label: 'Mission Control', // i18n-ignore: a spec's words
    thread: () => Promise.resolve({ ...thread(title), attached: ['T-0130.md attached'] }),
    onThreadChange: (l) => {
      threadListeners.add(l);
      return () => threadListeners.delete(l);
    },
    send: (text, opts) => {
      sent.push(text);
      options.push(opts);
      return Promise.resolve({
        id: 'Chat', // i18n-ignore: a spec's words
        title: 'Chat', // i18n-ignore: a spec's words
        messages: [
          { id: 'a', role: 'user', text },
          {
            id: 'b',
            role: 'agent',
            text: 'which one?', // i18n-ignore: a spec's words
            cards: [{ id: 'q', kind: 'choices', text: 'which one?', choices: [{ label: 'One' }] }], // i18n-ignore: a spec's words
          },
        ],
      });
    },
    act: () => Promise.resolve(thread('Chat')), // i18n-ignore: a spec's words
    newThread: () => Promise.resolve(thread('New chat')), // i18n-ignore: a spec's words
    // req-941 (SDK 1.166): its notice can be taken away.
    dismissNotice: () => {
      dismissed += 1;
      return dismissGate.then(() => thread('Dismissed')); // i18n-ignore: a spec's words
    },
    actOnMessage: (messageId, actionId) => {
      messageActs.push(`${messageId}:${actionId}`);
      return Promise.resolve(thread('Acted')); // i18n-ignore: a spec's words
    },
    // req-784 (SDK 1.134): one command, run by id.
    commands: () => [{ id: 'fresh', label: 'Start a fresh session' }], // i18n-ignore: a spec's words
    runCommand: (id) => (ran.push(id), Promise.resolve(thread('Fresh'))), // i18n-ignore: a spec's words
  };
  let targets: readonly ConversationTarget[] = [];
  const selectListeners = new Set<(id: string) => void>();
  let lit = false;
  let seenCalls = 0;
  const attentionListeners = new Set<() => void>();
  const news: ConversationTarget = {
    id: 't.pia',
    label: 'Pia', // i18n-ignore: a spec's words
    thread: () => Promise.resolve(thread('Pia')), // i18n-ignore: a spec's words
    send: () => Promise.resolve(thread('Pia')), // i18n-ignore: a spec's words
    act: () => Promise.resolve(thread('Pia')), // i18n-ignore: a spec's words
    newThread: () => Promise.resolve(thread('Pia')), // i18n-ignore: a spec's words
    needsAttention: () => lit,
    seen: () => {
      seenCalls += 1;
      lit = false;
      attentionListeners.forEach((l) => l());
    },
    onAttentionChange: (l) => {
      attentionListeners.add(l);
      return () => attentionListeners.delete(l);
    },
  };
  const targetListeners = new Set<() => void>();
  const api = {
    i18n,
    documents: { onChange: () => () => undefined, active: () => null },
    vault: { listVaults: () => Promise.resolve([{ id: 'notes', name: 'Notes', active: true }, { id: 'arch', name: 'Arch', active: false }]) }, // i18n-ignore: a spec's words
    backend: {
      invoke: (method: string, payload: unknown) => {
        backendCalls.push({ method, payload });
        return Promise.resolve({ block: 'VAULT CONTEXT — [1] arch/doc.md', hits: 1 });
      },
    },
    conversations: {
      targets: () => targets,
      startTurn: targetTurns(() => targets),
      gatherContext: (draft: ContextDraft) => {
        drafts.push(draft);
        return Promise.resolve([
          ...(draft.chips?.includes('note') === true ? [{ source: 'base.document', text: 'OPEN DOCUMENT day.md', subject: { path: 'days/day.md' } }] : []),
        ]);
      },
      turnVaults: () => Promise.resolve(['notes', 'arch']),
      onTargetsChange: (l: () => void) => {
        targetListeners.add(l);
        return () => targetListeners.delete(l);
      },
      registerTargets: () => () => undefined,
      select: (id: string) => selectListeners.forEach((l) => l(id)),
      onSelect: (l: (id: string) => void) => {
        selectListeners.add(l);
        return () => selectListeners.delete(l);
      },
    },
  } as unknown as ConversationPanelApi;
  return {
    api,
    ran,
    sent,
    options,
    backendCalls,
    drafts,
    dismissed: () => dismissed,
    messageActs,
    holdDismiss: () => {
      let release: () => void = () => undefined;
      dismissGate = new Promise<void>((resolve) => (release = resolve));
      return () => release();
    },
    changeThread: (next: string) => {
      title = next;
      threadListeners.forEach((l) => l());
    },
    threadListenerCount: () => threadListeners.size,
    request: (id: string) => selectListeners.forEach((l) => l(id)),
    setTargets: (list: 'mc' | 'mc+pia' | 'pia' | 'none') => {
      targets = list === 'mc' ? [target] : list === 'mc+pia' ? [target, news] : list === 'pia' ? [news] : [];
      targetListeners.forEach((l) => l());
    },
    light: (on: boolean) => {
      lit = on;
      attentionListeners.forEach((l) => l());
    },
    seenCalls: () => seenCalls,
    attentionListenerCount: () => attentionListeners.size,
    register: () => {
      targets = [target];
      targetListeners.forEach((l) => l());
    },
  };
}
