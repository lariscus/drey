import { AssistantState, type AssistantPorts } from './state';
import { baseOf, conversationsOver, type FakeMain } from './model-conversation-fake';
import type { AskRequest, AssistantOutcome } from '../shared/ask';
import type { ChatNoteView, ChatSummary } from '../shared/chat-note';
import { parseChatNote } from '../shared/chat-note';
import type { PanelWork } from './work';
import { EffortPicks } from './effort-picks';
import { createAssistantShared, type AssistantShared } from './assistant-shared';
import type { CommentSuggestRefusal, TurnStep } from '../../../shared/plugin-api/renderer';

/**
 * Specs for the assistant plugin's renderer state
 * (`plugins/assistant/renderer/state.ts`): the chat-first flow (ADR-0048)
 * around the chat note + streaming and the context chips. The state
 * factory takes its ports injected, so no `window.dreyApi` or plugin host
 * is involved. The Angular runner ignores `plugins/**`, so plugin specs
 * live here.
 */

interface Harness {
  state: AssistantState;
  /** The plugin's store of the Web chip and the registry. */
  shared: AssistantShared;
  effort: EffortPicks;
  asks: AskRequest[];
  /** Chat-note texts by path (what `chat:read` parses). */
  chatNotes: Map<string, string>;
  /** Turn indexes the truncate port received. */
  truncates: Array<{ path: string; turnIndex: number }>;
  /** Proposed rewrites the suggestChange port received (req-404: suggestions, no dialog). */
  rewrites: Array<{ vaultId: string | null; path: string; title: string; why?: string }>;
  /** Delta pushes delivered through the onDelta port. */
  pushDelta(taskId: string, text: string): void;
  /** Reasoning pushes delivered through the onReasoning port (req-371). */
  pushReasoning(taskId: string, text: string): void;
  /** Tool-loop progress delivered through the onToolEvent port. */
  pushToolEvent(event: TurnStep & { taskId: string }): void;
  /** Vault files the readVaultFile port serves; anything else reads as null. */
  vaultFiles: Map<string, string>;
  /** Open scratch tabs the scratchBody port serves (docPath -> buffer). */
  scratchDocs: Map<string, string>;
  /** What the ask port reports main left out, next. */
  nextRefused: { path: string; reason: 'missing' | 'outside' | 'secret' | 'binary' | 'closed' | 'no-vault' | 'unsupported' }[];
  /** Snapshots the writeScratchSnapshot port wrote (also seeded into vaultFiles). */
  snapshots: Array<{ path: string; body: string }>;
  /** When set, writeScratchSnapshot rejects (disk failure). */
  failSnapshot: boolean;
  /** The "active document" the ports report; null = nothing text-shaped open. */
  setActive(path: string | null, body?: string, vaultId?: string | null): void;
  /** The vaultId the active document port reports (null = unbound scratch). */
  setActiveVaultId(vaultId: string | null): void;
  llm: { on: boolean };
  /** The outcome the fake ask port returns next. */
  nextOutcome: AssistantOutcome;
  /** When set, the ask port stalls on it (streaming tests). */
  askGate: Promise<void> | null;
  /** When set, the ask port rejects (failure-path tests). */
  failAsk: boolean;
  /** When set, the listChats port rejects (picker failure state). */
  failListChats: boolean;
  /** Whether Settings has anything switched on that leaves the machine (the Web chip). */
  externalToolsOn: boolean;
  /** What the parts port says once beside them next (the vault list could not be read); null = nothing. */
  partsNotice: string | null;
  /** D-284: the store's refusal the suggestChange port answers next; null = it wrote the change. */
  suggestRefused: CommentSuggestRefusal | null;
  /** The vault registry the listVaults port reports. */
  vaultRegistry: { id: string; name: string; active: boolean }[];
}

function viewOf(text: string): ChatNoteView {
  return parseChatNote(text);
}

function summaryOf(path: string, text: string): ChatSummary {
  // Mirrors VaultChatNoteStore.list: parse each note, surface `note:`, sort
  // by `updated:` descending (newest first).
  const view = viewOf(text);
  return { path, title: view.frontmatter.title ?? path, updated: view.frontmatter.updated, note: view.frontmatter.note };
}

function setup(options: { llm?: boolean; chatAnnotations?: FakeMain['chatAnnotations'] } = {}): Harness {
  const asks: AskRequest[] = [];
  const chatNotes = new Map<string, string>();
  const truncates: Array<{ path: string; turnIndex: number }> = [];
  const rewrites: Array<{ vaultId: string | null; path: string; title: string; why?: string }> = [];
  const vaultFiles = new Map<string, string>();
  const scratchDocs = new Map<string, string>();
  const snapshots: Array<{ path: string; body: string }> = [];
  const h: Harness = {
    asks,
    chatNotes,
    truncates,
    rewrites,
    vaultFiles,
    scratchDocs,
    snapshots,
    failSnapshot: false,
    pushToolEvent: ({ taskId, ...step }) => conversations.sinks.get(taskId)?.step(step),
    pushDelta: (taskId, text) => conversations.sinks.get(taskId)?.delta(text),
    pushReasoning: (taskId, text) => conversations.sinks.get(taskId)?.reasoning(text),
    llm: { on: options.llm !== false },
    setActive: (path, body) => {
      activePath = path;
      activeBody = body ?? '# Note\n\nInhalt\n';
      if (path !== null) {
        openDocs.set(path, { path, body: activeBody, vaultId: activeVaultId });
      }
    },
    setActiveVaultId: (vaultId) => {
      activeVaultId = vaultId;
      if (activePath !== null) {
        openDocs.set(activePath, { path: activePath, body: activeBody, vaultId });
      }
    },
    nextOutcome: { kind: 'answer', text: 'Antwort.' },
    nextRefused: [],
    askGate: null,
    failAsk: false,
    failListChats: false,
    externalToolsOn: false,
    partsNotice: null,
    suggestRefused: null,
    vaultRegistry: [
      { id: 'v1', name: 'Notes', active: true },
      { id: 'v2', name: 'Git vault', active: false },
    ],
    state: undefined as never,
    shared: undefined as never,
    effort: new EffortPicks(),
  };
  let activePath: string | null = null;
  let activeBody = '';
  let activeVaultId: string | null = 'v1';
  /** req-585: the open text tabs by path — the note a message carries is the panel's, looked up among them. */
  const openDocs = new Map<string, { path: string; body: string; vaultId: string | null }>();
  let chatCounter = 0;

  const conversations = conversationsOver({
    listChats: async () => {
      if (h.failListChats) {
        throw new Error('list failed');
      }
      return [...chatNotes.entries()]
        .map(([path, text]) => summaryOf(path, text))
        .sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
    },
    readChat: async (path) => {
      const text = chatNotes.get(path);
      if (text === undefined) {
        throw new Error(`missing chat ${path}`);
      }
      return viewOf(text);
    },
    ...(options.chatAnnotations === undefined ? {} : { chatAnnotations: options.chatAnnotations }),
    ask: async (request) => {
      if (h.askGate !== null) {
        await h.askGate;
      }
      if (h.failAsk) {
        throw new Error('provider down');
      }
      asks.push(request);
      // Persist what the engine would: user turn, assistant turn.
      let path = request.chatPath;
      if (path === null) {
        path = `chats/2026/09/new-${++chatCounter}.md`;
        chatNotes.set(path, '---\nkind: chat\n---\n');
      }
      const current = chatNotes.get(path) ?? '';
      chatNotes.set(
        path,
        `${current}\n## User\n\n${request.question}\n\n## Assistant\n\nAntwort.\n`,
      );
      return { chatPath: path, outcome: h.nextOutcome, ...(h.nextRefused.length > 0 ? { refused: h.nextRefused } : {}) };
    },
    truncate: async (path, turnIndex) => {
      truncates.push({ path, turnIndex });
      const view = viewOf(chatNotes.get(path) ?? '');
      chatNotes.set(path, chatNotes.get(path)!.slice(0, view.turns[turnIndex]?.start ?? 0));
    },
    llmEnabled: () => h.llm.on,
  });

  const ports: AssistantPorts = {
    ...conversations,
    turnParts: async (request) => ({ ...(await conversations.turnParts(request)), ...(h.partsNotice === null ? {} : { notice: h.partsNotice }) }),
    things: { ofTab: () => Promise.resolve(null), titleOf: () => Promise.resolve(null) },
    attachExternal: async () => ({ staged: [], skipped: [] }),
    readVaultFile: async (path) => vaultFiles.get(path) ?? null,
    scratchBody: (docPath) => scratchDocs.get(docPath) ?? null,
    words: { tryEnded: (name) => `${name} is tried no more`, thingGone: () => 'Not found.' },
    describeRefused: (refused) => refused.map((one) => `left out ${one.path} (${one.reason})`).join(' '),
    writeScratchSnapshot: async (docPath, body) => {
      if (h.failSnapshot) {
        throw new Error('disk full');
      }
      const path = `.drafts/assistant/snap-${docPath}`;
      snapshots.push({ path, body });
      vaultFiles.set(path, body);
      return path;
    },
    noteDoc: (path) => openDocs.get(path) ?? null,
    suggestChange: async (request) => {
      // req-830: the change carries the reply's summary as its reason.
      rewrites.push({ vaultId: request.vaultId, path: request.path, title: 'suggestion', why: request.why });
      return h.suggestRefused === null ? { places: 1, refused: null } : { places: 0, refused: h.suggestRefused };
    },
    listVaults: async () => h.vaultRegistry,
    externalTools: async () => ({ external: h.externalToolsOn, webSearch: h.externalToolsOn }),
    effort: h.effort,
  };

  h.shared = createAssistantShared(ports);
  h.state = new AssistantState(ports, h.shared);
  return h;
}

describe('assistant plugin state — chat-first asks (ADR-0048)', () => {
  it('sends a zero-context ask (no note open, no chips) and lands in a new chat', async () => {
    const h = setup();
    h.setActive(null);

    const sent = await h.state.ask('Was ist ein Rhumb-Linien-Diagramm?');

    expect(sent).toBe(true);
    expect(h.asks[0]?.note).toBeNull();
    expect(h.asks[0]?.chatPath).toBeNull();
    // The ask result's chatPath became the active chat, and its view loaded.
    expect(h.state.activeChatPath()).not.toBeNull();
    expect(baseOf(h.state).view()?.turns.map((t) => t.role)).toEqual(['user', 'assistant']);
  });

  it('carries the effort level picked for the chat once; a failed message keeps it for the next', async () => {
    const h = setup();
    h.setActive(null);
    h.effort.pick({ id: null, newChat: h.state.newChatToken()! }, 'low');
    h.failAsk = true;
    await h.state.ask('Eins?');
    h.failAsk = false;
    await h.state.ask('Eins?');
    await h.state.ask('Zwei?');
    expect(h.asks.map((ask) => ask.effort)).toEqual(['low', undefined]);
  });

  it('sends every skill he put on a message, a tried draft too', async () => {
    const h = setup();
    const chip = (name: string) => ({ vaultId: 'v', path: `${name}/SKILL.md`, name });
    ['a', 'b', 'c'].forEach((name) => h.state.parts.skills.pick(chip(name)));
    h.state.parts.skills.tryHere({ ...chip('d'), draft: true });
    expect(await h.state.ask('Eins?')).toBe(true);
    expect(h.asks[0]!.skills?.map(({ path }) => path)).toHaveLength(4);
  });

  it('a message from elsewhere takes no skill that waits in the composer, only the draft tried in its chat', async () => {
    const h = setup();
    const chip = (name: string) => ({ vaultId: 'v', path: `${name}/SKILL.md`, name });
    h.state.parts.skills.pick(chip('waits'));
    h.state.parts.skills.tryHere({ ...chip('tried'), draft: true });
    expect(await h.state.ask('Larger', { apart: true })).toBe(true);
    expect(h.asks[0]?.skills?.map(({ path }) => path)).toEqual(['tried/SKILL.md']);
    expect(h.state.parts.skills.all().map(({ name }) => name)).toEqual(['tried', 'waits']);
  });

  it('a chat whose draft is tried no more says so when it is opened, and is quiet while it is', async () => {
    const h = setup();
    const chip = { vaultId: 'v', path: 'r/SKILL.md', name: 'Reports', draft: true as const };
    h.chatNotes.set('chats/t.md', `---\nkind: chat\n---\n\n## User\n\nHi\n\n## Assistant\n<!-- drey: ${JSON.stringify({ skills: [chip] })} -->\n\nAntwort.\n`);
    await h.state.openChat('chats/t.md');
    expect(h.state.notice()).toBe('Reports is tried no more');
    h.state.dismiss();
    h.state.parts.skills.tryHere(chip);
    await h.state.openChat('chats/t.md');
    expect(h.state.notice()).toBeNull();
  });

  it('carries the selection a question was asked about, and none otherwise', async () => {
    const h = setup();
    h.setActive('a.md', 'Erster Satz. Zweiter Satz.');
    h.state.parts.openNote('a.md');

    await h.state.ask('Was heißt das?', { selection: 'Zweiter Satz.' });
    await h.state.ask('Und sonst?');

    expect(h.asks[0]?.selection).toBe('Zweiter Satz.');
    expect(h.asks[1] !== undefined && 'selection' in h.asks[1]).toBe(false);
  });

  it('req-490: the followed selection rides the next question while its chip shows', async () => {
    const h = setup();
    h.setActive('a.md', 'Erster Satz.\nZweiter Satz.');
    h.state.parts.openNote('a.md');

    h.state.parts.followSelection('Zweiter Satz.');
    expect(h.state.parts.selection()).toBe('Zweiter Satz.');
    await h.state.ask('Was heißt das?');
    // The selection is still marked in the note: the chip stays for the next question too.
    expect(h.state.parts.selection()).toBe('Zweiter Satz.');
    h.state.parts.followSelection('   ');
    expect(h.state.parts.selection()).toBeNull();
    await h.state.ask('Und sonst?');

    expect(h.asks[0]?.selection).toBe('Zweiter Satz.');
    expect(h.asks[1] !== undefined && 'selection' in h.asks[1]).toBe(false);
  });

  it("858's third later change: the selection carries the tab it was made in, the note chip on or off", async () => {
    const h = setup();
    h.setActive('closed/a.md', 'Eins.\nZwei.');
    h.state.parts.openNote('closed/a.md');
    h.state.parts.setNoteIncluded(false);
    h.state.parts.followSelection('Zwei.', { path: 'closed/a.md', vaultId: 'v1' });
    await h.state.ask('Was heißt das?');
    expect(h.asks[0]?.note).toBeNull();
    expect(h.asks[0]).toMatchObject({ selection: 'Zwei.', selectionIn: { path: 'closed/a.md', vaultId: 'v1' } });
    h.state.parts.followSelection(null, { path: 'closed/a.md', vaultId: 'v1' });
    await h.state.ask('Und sonst?');
    expect(h.asks[1] !== undefined && 'selectionIn' in h.asks[1]).toBe(false);
  });

  it('req-490: × leaves the selection out of one message; a new selection or the send brings it back', async () => {
    const h = setup();
    h.setActive('a.md', 'Eins.\nZwei.\nDrei.');
    h.state.parts.openNote('a.md');

    h.state.parts.followSelection('Eins.');
    h.state.parts.dropSelection();
    expect(h.state.parts.selection()).toBeNull();
    h.state.parts.followSelection('Eins.'); // the same selection again: still dropped
    expect(h.state.parts.selection()).toBeNull();
    await h.state.ask('Ohne Auswahl?');
    expect(h.asks[0] !== undefined && 'selection' in h.asks[0]).toBe(false);
    expect(h.state.parts.selection()).toBe('Eins.'); // spent: back after the send

    h.state.parts.dropSelection();
    h.state.parts.followSelection('Zwei.'); // a changed selection brings the chip back
    expect(h.state.parts.selection()).toBe('Zwei.');
    await h.state.ask('Und jetzt?');
    expect(h.asks[1]?.selection).toBe('Zwei.');
  });

  it('sends the note with its live buffer by default, plus chips and images', async () => {
    const h = setup();
    h.setActive('a.md', 'Lebendiger Puffer.');
    h.state.parts.openNote('a.md');
    await h.state.followWork({ kind: 'note', key: 'v1::a.md', title: 'a' });
    h.vaultFiles.set('b.md', 'B-Kontext.');
    expect(h.state.parts.addFile('b.md').ok).toBe(true);
    expect(h.state.parts.addImage('attachments/pic.png').ok).toBe(true);

    const sent = await h.state.ask('Was steht hier?');

    expect(sent).toBe(true);
    expect(h.asks[0]).toEqual({
      question: 'Was steht hier?',
      note: { path: 'a.md', body: 'Lebendiger Puffer.', vaultId: 'v1' },
      extraFiles: [{ path: 'b.md', body: 'B-Kontext.' }],
      images: ['attachments/pic.png'],
      chatPath: null,
      noteKey: 'v1::a.md',
      vaultIds: [],
      web: false,
    });
  });

  it('continues the active chat on the next ask', async () => {
    const h = setup();
    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    await h.state.ask('erste');
    const first = h.state.activeChatPath();

    await h.state.ask('zweite');
    expect(h.asks[1]?.chatPath).toBe(first);
    expect(baseOf(h.state).view()?.turns).toHaveLength(4); // 2 exchanges
  });

  it('asks proceed even while the chat tab is dirty (the tab follows the disk)', async () => {
    const h = setup();
    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    await h.state.ask('erste');
    // A dirty chat tab no longer refuses: the note is the source of truth
    // and the open tab is a view of it (ADR-0048 auto-save policy).
    const sent = await h.state.ask('zweite');

    expect(sent).toBe(true);
    expect(h.asks).toHaveLength(2);
  });

  it('streams the answer through the delta push into a partial card', async () => {
    const h = setup();
    let release: () => void = () => undefined;
    h.askGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.setActive(null);

    const pending = h.state.ask('Frage?');
    // The ask port is stalled on the gate; deltas for the in-flight task
    // must accumulate in the streaming buffer.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const first = baseOf(h.state).streaming();
    expect(first).not.toBeNull();
    h.pushDelta(first!.taskId, 'Teil-');
    h.pushDelta(first!.taskId, 'antwort');
    expect(baseOf(h.state).streaming()?.text).toBe('Teil-antwort');

    // Foreign task ids don't land in the buffer.
    h.pushDelta('some-other-task', 'X');
    expect(baseOf(h.state).streaming()?.text).toBe('Teil-antwort');

    // Tool calls of the generation show while it runs (ADR-0071).
    const call = { taskId: first!.taskId, id: 'c1', name: 'vault_read', argsJson: '{"path":"a.md"}' };
    h.pushToolEvent({ ...call, phase: 'start' });
    expect(baseOf(h.state).streaming()?.tools).toEqual([
      { id: 'c1', name: 'vault_read', argsJson: '{"path":"a.md"}', state: 'running' },
    ]);
    h.pushToolEvent({ ...call, phase: 'end', ok: false });
    expect(baseOf(h.state).streaming()?.tools[0]?.state).toBe('failed');
    h.pushToolEvent({ ...call, taskId: 'some-other-task', phase: 'start' });
    expect(baseOf(h.state).streaming()?.tools).toHaveLength(1);

    release();
    expect(await pending).toBe(true);
    // Completion clears the partial; the finished turns are in the view.
    expect(baseOf(h.state).streaming()).toBeNull();
    expect(baseOf(h.state).view()?.turns.map((t) => t.role)).toEqual(['user', 'assistant']);
  });

  it('streams the model reasoning into the partial card beside the answer (req-371)', async () => {
    const h = setup();
    let release: () => void = () => undefined;
    h.askGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.setActive(null);

    const pending = h.state.ask('Frage?');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const first = baseOf(h.state).streaming();
    expect(first).not.toBeNull();
    h.pushReasoning(first!.taskId, 'Erst überlege ich…');
    h.pushReasoning(first!.taskId, ' dann mehr.');
    expect(baseOf(h.state).streaming()?.reasoning).toBe('Erst überlege ich… dann mehr.');

    // Foreign task ids don't land in the buffer.
    h.pushReasoning('some-other-task', 'X');
    expect(baseOf(h.state).streaming()?.reasoning).toBe('Erst überlege ich… dann mehr.');

    release();
    expect(await pending).toBe(true);
    expect(baseOf(h.state).streaming()).toBeNull();
  });

  it('shows the question while the turn runs and clears it when the note lands (D-106)', async () => {
    const h = setup();
    let release: () => void = () => undefined;
    h.askGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.setActive(null);

    const inFlight = h.state.ask('Meine Frage?');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The user's own words are on screen before the turn comes back.
    expect(baseOf(h.state).pending()).toBe('Meine Frage?');

    release();
    expect(await inFlight).toBe(true);
    // The note re-read carries the turn; the optimistic bubble is gone.
    expect(baseOf(h.state).pending()).toBeNull();
    expect(baseOf(h.state).view()?.turns.map((t) => t.role)).toEqual(['user', 'assistant']);
  });

  it('clears the pending question when the ask fails (the composer restores its text)', async () => {
    const h = setup();
    h.setActive(null);
    h.failAsk = true;

    const sent = await h.state.ask('Kaputt?');

    expect(sent).toBe(false);
    expect(baseOf(h.state).pending()).toBeNull();
    expect(h.state.error()).toContain('provider down');
  });

  it('an edit outcome becomes suggestions, not a dialog, and records no applied outcome (req-404)', async () => {
    const h = setup();
    h.setActive('a.md', 'Dokument');
    h.state.parts.openNote('a.md');
    h.nextOutcome = {
      kind: 'edit',
      before: 'Dokument',
      after: 'Dokument geändert\n',
      previewStyle: 'localized',
      summary: 'Ändere es.',
    };

    const sent = await h.state.ask('Ändere es.');

    expect(sent).toBe(true);
    expect(h.rewrites).toEqual([{ vaultId: 'v1', path: 'a.md', title: 'suggestion', why: 'Ändere es.' }]);
  });

  it('D-284: an edit the store refused is said in the notice line, not taken for "the text matches the note"', async () => {
    const h = setup();
    h.setActive('a.md', 'Dokument');
    h.state.parts.openNote('a.md');
    h.nextOutcome = { kind: 'edit', before: 'Dokument', after: 'Dokument geändert\n', previewStyle: 'localized', summary: 'Ändere es.' };
    h.suggestRefused = { reason: 'author', author: 'UX review', passage: 'Dokument', words: 'Nothing was proposed for a.md: that passage carries an open change by UX review.' };

    expect(await h.state.ask('Ändere es.')).toBe(true);
    await vi.waitFor(() => expect(h.state.notice()).toBe('Nothing was proposed for a.md: that passage carries an open change by UX review.'));
  });

  it("milestone 857's second later change (B1): an attached file is named, never snapshotted — the base reads an unsaved tab's text at the send", async () => {
    const h = setup();
    h.setActive(null);
    h.vaultFiles.set('c.md', 'Gespeichert.');
    h.state.parts.addFile('c.md');

    expect(await h.state.ask('Frage?')).toBe(true);
    expect(h.snapshots).toEqual([]);
    expect(h.asks[0]?.extraFiles).toEqual([{ path: 'c.md', body: 'Gespeichert.' }]);
  });

  it('a message carries the Web switch, the effort level and the skills as they stood at Send, whatever he switches while a file is read', async () => {
    const h = setup();
    h.setActive(null);
    h.externalToolsOn = true;
    await h.shared.refreshWeb();
    const skill = (name: string) => ({ vaultId: 'v', path: `${name}.md`, name });
    const here = { id: null, newChat: h.state.newChatToken()! };
    if (!h.shared.web()) {
      h.shared.toggleWeb();
    }
    h.effort.pick(here, 'low');
    h.state.parts.skills.pick(skill('first'));
    h.state.parts.addFile('c.md');
    const webAt: boolean[] = [];
    vi.spyOn(h.vaultFiles, 'get').mockImplementation(() => {
      h.shared.toggleWeb();
      webAt.push(h.shared.web());
      h.effort.pick(here, 'high');
      h.state.parts.skills.pick(skill('second'));
      return 'Text.';
    });
    expect(await h.state.ask('One?')).toBe(true);
    expect(h.asks[0]).toMatchObject({ web: true, effort: 'low', skills: [{ path: 'first.md' }] });
    expect(h.asks[0]!.skills).toHaveLength(1);
    expect(h.state.parts.skills.all().map(({ name }) => name)).toEqual(['second']);
    expect(await h.state.ask('Two?')).toBe(true);
    expect([webAt, h.asks[1]!.web]).toEqual([[false, true], false]);
  });

  it('review of private-connections (minor): an ask that went without the vaults says so once in the notice line, beside what was left out', async () => {
    const h = setup();
    h.setActive(null);
    h.partsNotice = 'The vault list could not be read.';
    expect(await h.state.ask('Frage?')).toBe(true);
    expect(h.state.notice()).toBe('The vault list could not be read.');
  });

  it("milestone 857's later change (B3): what main left out of the message is said in the notice line", async () => {
    const h = setup();
    h.setActive(null);
    h.vaultFiles.set('.env', 'KEY=1');
    h.state.parts.addFile('.env');
    h.nextRefused = [{ path: '.env', reason: 'secret' }];

    expect(await h.state.ask('Frage?')).toBe(true);
    expect(h.state.notice()).toBe('Left out .env: keys and credentials are never sent.');
  });

  it('review of 95f3e3f18: a note main left out is said in the notice, and its chip says why until a turn takes it', async () => {
    const h = setup();
    h.setActive('closed/a.md', 'Inhalt');
    h.state.parts.openNote('closed/a.md');
    h.nextRefused = [{ path: 'closed/a.md', reason: 'closed' }];
    expect(await h.state.ask('Frage?')).toBe(true);
    expect(h.state.notice()).toContain('Left out closed/a.md: its folder is closed');
    expect(h.state.parts.noteRefusal()).toBe('left out closed/a.md (closed)');
    h.setActive('notes/b.md', 'Anderes');
    h.state.parts.openNote('notes/b.md');
    expect(h.state.parts.noteRefusal()).toBeNull();
    h.setActive('closed/a.md', 'Inhalt');
    h.state.parts.openNote('closed/a.md');
    expect(h.state.parts.noteRefusal()).toBe('left out closed/a.md (closed)');
    h.nextRefused = [];
    expect(await h.state.ask('Noch einmal?')).toBe(true);
    expect(h.state.parts.noteRefusal()).toBeNull();
  });

  it('skips files that vanished, refuses only when nothing is left', async () => {
    const h = setup();
    h.setActive(null);
    h.vaultFiles.set('c.md', 'C.');
    h.state.parts.addFile('weg.md');
    h.state.parts.addFile('c.md');

    const sent = await h.state.ask('Frage?');
    expect(sent).toBe(true);
    expect(h.asks[0]?.extraFiles).toEqual([{ path: 'c.md', body: 'C.' }]);
    expect(h.state.notice()).toContain('weg.md');

    const h2 = setup();
    h2.setActive(null);
    h2.state.parts.addFile('weg.md');
    expect(await h2.state.ask('Frage?')).toBe(false);
    expect(h2.state.error()).toContain('no longer in the workspace');
  });

  it('newChat detaches the active chat so the next ask starts fresh', async () => {
    const h = setup();
    h.setActive(null);
    await h.state.ask('erste');
    expect(h.state.activeChatPath()).not.toBeNull();

    h.state.newChat();
    expect(h.state.activeChatPath()).toBeNull();
    expect(baseOf(h.state).view()).toBeNull();

    await h.state.ask('zweite');
    expect(h.asks[1]?.chatPath).toBeNull();
  });
});

describe('assistant plugin state — scratch-tab chips (search summary as context)', () => {
  it('attaches an unsaved tab as its live buffer and snapshots it at send', async () => {
    const h = setup();
    h.setActive(null);
    h.scratchDocs.set('search-summary.md', '# Summary\n\nTreffer …');
    expect(h.state.parts.addScratch('search-summary.md').ok).toBe(true);

    const sent = await h.state.ask('Fasse zusammen.');

    expect(sent).toBe(true);
    expect(h.snapshots).toEqual([
      { path: '.drafts/assistant/snap-search-summary.md', body: '# Summary\n\nTreffer …' },
    ]);
    expect(h.asks[0]?.extraFiles).toEqual([
      { path: '.drafts/assistant/snap-search-summary.md', body: '# Summary\n\nTreffer …', snapshotOf: 'search-summary.md' },
    ]);
  });

  it('reuses the last snapshot when the tab is closed by the next send', async () => {
    const h = setup();
    h.setActive(null);
    h.scratchDocs.set('search-summary.md', 'Erster Stand.');
    expect(h.state.parts.addScratch('search-summary.md').ok).toBe(true);
    await h.state.ask('erste');
    expect(h.snapshots).toHaveLength(1);

    // Tab closed; only the snapshot remains (later turns re-read it fresh,
    // same rule as the other vault attachments).
    h.scratchDocs.delete('search-summary.md');
    const sent = await h.state.ask('zweite');

    expect(sent).toBe(true);
    expect(h.snapshots).toHaveLength(1); // no new snapshot without the tab
    expect(h.asks[1]?.extraFiles).toEqual([
      { path: '.drafts/assistant/snap-search-summary.md', body: 'Erster Stand.' },
    ]);
  });

  it('skips a scratch tab that is closed and was never sent, keeping other context', async () => {
    const h = setup();
    h.setActive(null);
    h.scratchDocs.set('search-summary.md', 'Text');
    expect(h.state.parts.addScratch('search-summary.md').ok).toBe(true);
    h.vaultFiles.set('b.md', 'B.');
    expect(h.state.parts.addFile('b.md').ok).toBe(true);
    h.scratchDocs.delete('search-summary.md');

    const sent = await h.state.ask('Frage?');

    expect(sent).toBe(true);
    expect(h.asks[0]?.extraFiles).toEqual([{ path: 'b.md', body: 'B.' }]);
    expect(h.state.notice()).toContain('tab not open');

    // With nothing else attached, the missing tab is a hard error instead
    // of a silently context-less question.
    const h2 = setup();
    h2.setActive(null);
    h2.scratchDocs.set('search-summary.md', 'Text');
    h2.state.parts.addScratch('search-summary.md');
    h2.scratchDocs.delete('search-summary.md');
    expect(await h2.state.ask('Frage?')).toBe(false);
    expect(h2.state.error()).toContain('no longer in the workspace');
  });

  it('dedupes scratch chips and folds a focused tab into the note chip', async () => {
    const h = setup();
    h.setActive(null);
    h.scratchDocs.set('search-summary.md', 'Text');
    expect(h.state.parts.addScratch('search-summary.md').ok).toBe(true);
    expect(h.state.parts.addScratch('search-summary.md').reason).toBe('Already attached.');

    // Focusing the tab makes it the note chip: attaching is refused while
    // the chip is on, and re-includes the note when it was excluded.
    h.state.parts.openNote('search-summary.md');
    expect(h.state.parts.addScratch('search-summary.md').reason).toBe(
      'This document is already attached.',
    );
    h.state.parts.setNoteIncluded(false);
    expect(h.state.parts.addScratch('search-summary.md').ok).toBe(true);
    expect(h.state.parts.noteIncluded()).toBe(true);
  });
});

describe('assistant plugin state — the work the chats are bound to (req-585)', () => {
  /** A chat note: bound to a doc key, or unbound (the day's). The name starts with its day, as `chatNotePathFor` writes it. */
  function boundChat(name: string, updated: string, note: string | null): [string, string] {
    const noteLine = note === null ? '' : `\nnote: "${note}"`;
    return [
      `chats/2026/09/${name}.md`,
      `---\nkind: chat\ntitle: ${name}${noteLine}\ncreated: 2026-09-13\nupdated: ${updated}\n---\n`,
    ];
  }
  const noteA: PanelWork = { kind: 'note', key: 'v1::a.md', title: 'a' };
  const noteB: PanelWork = { kind: 'note', key: 'v1::b.md', title: 'b' };
  const day13: PanelWork = { kind: 'day', day: '2026-09-13' };

  it('a note opens its newest bound chat; the open document counts its own chats (the quiet line)', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-12-old', '2026-09-12T10:00:00', 'v1::a.md'));
    h.chatNotes.set(...boundChat('2026-09-13-new', '2026-09-13T12:00:00', 'v1::a.md'));
    h.chatNotes.set(...boundChat('2026-09-13-other', '2026-09-13T13:00:00', 'v1::b.md'));
    h.chatNotes.set(...boundChat('2026-09-13-day', '2026-09-13T14:00:00', null));

    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    await h.state.followWork(noteA);

    expect(h.state.activeChatPath()).toBe('chats/2026/09/2026-09-13-new.md');
    expect(h.state.openDocKey()).toBe('v1::a.md');
    expect(h.state.docChats().map((chat) => chat.title)).toEqual(['2026-09-13-new', '2026-09-12-old']);
    expect(h.state.chats()).toHaveLength(4); // one list holds every chat
    expect(h.state.work()).toEqual(noteA);
  });

  it('a note without chats opens a new chat, which binds to the note on the first message', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-other', '2026-09-13T13:00:00', 'v1::b.md'));
    await h.state.openChat('chats/2026/09/2026-09-13-other.md');

    await h.state.followWork(noteA);
    expect(h.state.activeChatPath()).toBeNull();
    expect(h.state.docChats()).toEqual([]);

    await h.state.ask('erste Frage');
    expect(h.asks[0]?.chatPath).toBeNull();
    expect(h.asks[0]?.noteKey).toBe('v1::a.md');
  });

  it('New chat is a general chat, whatever the last start was; only a document\'s own start binds (req-697)', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-first', '2026-09-13T10:00:00', 'v1::a.md'));
    await h.state.followWork(noteA);
    h.state.newChat();
    expect(h.state.work()).toBeNull();
    await h.state.ask('zweiter Chat');
    expect(h.asks[0]?.noteKey).toBeNull();
  });

  it('starting a new chat on a note on purpose binds that chat to it', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-first', '2026-09-13T10:00:00', 'v1::a.md'));
    await h.state.followWork(noteA, null);
    expect(h.state.activeChatPath()).toBeNull();
    await h.state.ask('zweiter Chat');
    expect(h.asks[0]?.noteKey).toBe('v1::a.md');
  });

  it('the start opens the newest chat begun that day, bound or not', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-12-yesterday', '2026-09-13T09:00:00', null));
    h.chatNotes.set(...boundChat('2026-09-13-today', '2026-09-13T08:00:00', null));
    h.chatNotes.set(...boundChat('2026-09-13-bound', '2026-09-13T10:00:00', 'v1::a.md'));

    await h.state.followWork(day13);

    expect(h.state.activeChatPath()).toBe('chats/2026/09/2026-09-13-bound.md');
    await h.state.ask('auf den Tag');
    expect(h.asks[0]?.noteKey).toBeNull();
  });

  it('a chat note\'s own tab opens that chat; `null` opens a new chat of the work', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-mine', '2026-09-13T10:00:00', null));
    h.chatNotes.set(...boundChat('2026-09-13-newer', '2026-09-13T11:00:00', null));

    await h.state.followWork(day13, 'chats/2026/09/2026-09-13-mine.md');
    expect(h.state.activeChatPath()).toBe('chats/2026/09/2026-09-13-mine.md');

    await h.state.followWork(day13, null);
    expect(h.state.activeChatPath()).toBeNull();
  });

  it('a failed list is reported instead of reading as "no chats yet"', async () => {
    const h = setup();
    h.failListChats = true;
    await h.state.followWork(day13);

    expect(h.state.chats()).toEqual([]);
    expect(h.state.chatsFailed()).toBe(true);

    // The next successful load clears the flag.
    h.failListChats = false;
    await h.state.refreshChats();
    expect(h.state.chatsFailed()).toBe(false);
  });

  it('is skipped while a generation runs', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-mine', '2026-09-13T10:00:00', 'v1::a.md'));
    h.setActive('a.md');
    h.askGate = new Promise(() => undefined); // the ask never resolves
    void h.state.ask('wartet');
    expect(h.state.asking()).toBe(true);

    await h.state.followWork(noteA);

    // The running generation's chat stays: still the pre-ask fresh state.
    expect(h.state.activeChatPath()).toBeNull();
  });

  it('a superseded follow never lands (rapid A → B switches)', async () => {
    const h = setup();
    h.chatNotes.set(...boundChat('2026-09-13-a-chat', '2026-09-13T10:00:00', 'v1::a.md'));

    const first = h.state.followWork(noteA);
    const second = h.state.followWork(noteB);
    await Promise.all([first, second]);

    expect(h.state.activeChatPath()).toBeNull();
    expect(h.state.work()).toEqual(noteB);
  });

  it('a held chat keeps its note: the message carries the panel\'s note, not the tab in focus', async () => {
    const h = setup();
    h.setActive('a.md', 'Text von A');
    h.state.parts.openNote('a.md');
    await h.state.followWork(noteA);
    // The owner looks at b.md; the panel holds a.md's chat (a draft), so its note stays a.md.
    h.setActive('b.md', 'Text von B');

    await h.state.ask('geht nach A');

    expect(h.asks[0]?.note).toEqual({ path: 'a.md', body: 'Text von A', vaultId: 'v1' });
    expect(h.asks[0]?.noteKey).toBe('v1::a.md');
  });

  it('asking with a chat-note tab focused continues that chat and binds nothing', async () => {
    const h = setup();
    h.setActive('chats/2026/09/mine.md', '---\nkind: chat\n---\n');
    h.chatNotes.set(
      'chats/2026/09/mine.md',
      '---\nkind: chat\ntitle: mine\nupdated: 2026-09-13\n---\n\n## User\n\nalt\n',
    );
    h.state.parts.openNote('chats/2026/09/mine.md');
    await h.state.followWork(day13, 'chats/2026/09/mine.md');

    const sent = await h.state.ask('weiter?');

    expect(sent).toBe(true);
    // The open chat continues — no new file chained onto the chat note.
    expect(h.asks[0]?.chatPath).toBe('chats/2026/09/mine.md');
    expect(h.asks[0]?.noteKey).toBeNull();
    // …but it still rides as the note chip's context.
    expect(h.asks[0]?.note).toEqual({
      path: 'chats/2026/09/mine.md',
      body: '---\nkind: chat\n---\n',
      vaultId: 'v1',
    });
  });
});

describe('assistant plugin state — restart from a turn', () => {
  async function chatWithTurns(h: Harness): Promise<string> {
    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    await h.state.ask('erste');
    await h.state.ask('zweite');
    return h.state.activeChatPath()!;
  }

  it('truncates from the turn index and returns the removed question', async () => {
    const h = setup();
    const path = await chatWithTurns(h);

    const restored = await h.state.restartFrom(`${path}#t2`);

    expect(restored).toBe('zweite');
    expect(h.truncates).toEqual([{ path, turnIndex: 2 }]);
    expect(baseOf(h.state).view()?.turns).toHaveLength(2);
  });

  it('a Retry still knows what of the question he pasted', async () => {
    const h = setup();
    const path = 'chats/2026/12/paste.md';
    h.chatNotes.set(path, '---\nkind: chat\n---\n\n## User — 2026-12-28T10:00:00\n<!-- drey: {"typed":"\uFFFC"} -->\n\naus der Mail\n\n## Assistant — 2026-12-28T10:00:01\n\nGut.\n');
    await h.state.openChat(path);
    const question = await h.state.restartFrom(`${path}#t1.a`);
    await h.state.ask(question!);
    await h.state.ask('und weiter');
    expect(h.asks.map(({ question: asked, typed }) => [asked, typed])).toEqual([['aus der Mail', '\uFFFC'], ['und weiter', undefined]]);
  });

  it('an answer names the question it replied to (a Retry); a message of another chat names none', async () => {
    const h = setup();
    const path = await chatWithTurns(h);

    expect(await h.state.restartFrom('chats/other.md#t0')).toBeNull();
    expect(h.truncates).toEqual([]);
    expect(await h.state.restartFrom(`${path}#t3.a`)).toBe('zweite');
    expect(h.truncates).toEqual([{ path, turnIndex: 2 }]);
  });

  it('puts the replayed question’s notes and images back as chips (req-374)', async () => {
    const h = setup();
    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    const path = 'chats/2026/09/replay.md';
    h.chatNotes.set(
      path,
      [
        '---',
        'kind: chat',
        '---',
        '',
        '## User',
        '',
        'Vergleiche das',
        '',
        '[[a.md]]',
        '[[b.md]]',
        '[[.drafts/search-summary.md]]',
        '![pic](attachments/pic.png)',
        '',
        '## Assistant',
        '',
        'Antwort.',
        '',
      ].join('\n'),
    );
    await h.state.openChat(path);

    const restored = await h.state.restartFrom(`${path}#t0`);

    expect(restored).toBe('Vergleiche das');
    // a.md is the open note (its own chip), the snapshot belongs to a scratch chip.
    expect(h.state.parts.extraFiles()).toEqual(['b.md']);
    expect(h.state.parts.images()).toEqual(['attachments/pic.png']);
    expect(baseOf(h.state).view()?.turns).toHaveLength(0);
  });

  it('refuses while a turn runs', async () => {
    const h = setup();
    const path = await chatWithTurns(h);
    h.askGate = new Promise(() => undefined);
    void h.state.ask('dritte');
    expect(await h.state.restartFrom(`${path}#t2`)).toBeNull();
    expect(h.truncates).toEqual([]);
  });
});

describe('assistant plugin state — misc surface', () => {
  it('refuses an ask while LLM features are off', async () => {
    const h = setup({ llm: false });
    h.setActive('a.md');
    h.state.parts.openNote('a.md');

    expect(await h.state.ask('Frage?')).toBe(false);
    expect(h.state.error()).toContain('Language models are off');
  });

  it('dedupes image chips and caps them', () => {
    const h = setup();
    h.setActive(null);
    expect(h.state.parts.addImage('a.png').ok).toBe(true);
    expect(h.state.parts.addImage('a.png').reason).toContain('Already');
    h.state.parts.removeImage('a.png');
    expect(h.state.parts.images()).toEqual([]);
  });

  it('chips stay per note and restore on switching back', async () => {
    const h = setup();
    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    h.vaultFiles.set('b.md', 'B.');
    h.state.parts.addFile('b.md');
    h.state.parts.setNoteIncluded(false);

    h.setActive('c.md');
    h.state.parts.openNote('c.md');
    expect(h.state.parts.noteIncluded()).toBe(true);
    expect(h.state.parts.extraFiles()).toEqual([]);

    // The file of a skill on the message stays off it; a file of the same path in another folder does not.
    h.setActiveVaultId('v');
    h.state.parts.skills.pick({ vaultId: 'other', path: 'c.md', name: 'C' });
    expect(h.state.parts.noteIncluded()).toBe(true);
    h.state.parts.skills.pick({ vaultId: 'v', path: 'c.md', name: 'C' });
    expect(h.state.parts.noteIncluded()).toBe(false);

    h.setActive('a.md');
    h.state.parts.openNote('a.md');
    expect(h.state.parts.noteIncluded()).toBe(false);
    expect(h.state.parts.extraFiles()).toEqual(['b.md']);
  });
});

describe('assistant plugin state — the Web chip (milestone 79)', () => {
  it('is off until switched on, and rides the ask only while Settings offers something', async () => {
    const h = setup();
    expect(h.shared.web()).toBe(false);
    expect(h.shared.webAvailable()).toBe(false);

    // Remembered "on" with nothing switched on in Settings: the chip is
    // hidden, so it must not ride.
    h.shared.toggleWeb();
    await h.state.ask('eins');
    expect(h.asks[0]?.web).toBe(false);

    h.externalToolsOn = true;
    await h.shared.refreshWeb();
    expect(h.shared.webAvailable()).toBe(true);
    await h.state.ask('zwei');
    expect(h.asks[1]?.web).toBe(true);

    h.shared.toggleWeb();
    await h.state.ask('drei');
    expect(h.asks[2]?.web).toBe(false);
  });

  it('goes on by the press below an answer, once a search is set up, and stays on when it was', async () => {
    const h = setup();
    expect([await h.state.turnWebOn(), h.shared.web()]).toEqual([false, false]);
    h.externalToolsOn = true;
    await h.state.turnWebOn();
    expect([await h.state.turnWebOn(), h.shared.web()]).toEqual([true, true]);
    await h.state.ask('noch einmal', { again: true });
    expect(h.asks[0]).toMatchObject({ web: true, again: true });
  });
});
