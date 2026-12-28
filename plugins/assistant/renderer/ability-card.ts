/**
 * What the abilities of other plugins show under an answer (ADR-0204): the card of a call that waits for the owner's
 * click, with all of the input the click runs, in its title or below it, and a row for each thing an answer is about,
 * read anew each time it is drawn. What a card says after the click stands in the chat's note; only a running call is
 * known here.
 */
import { withNamedSigns } from '../../../shared/architecture-change/hidden-signs';
import type { MessageKey } from '../../../shared/i18n';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import type { AbilityThing } from '../../../shared/plugin-api';
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import { ABILITY_IPC, THINGS_CHANGED, type CardPressed, type CardRef, type PressRef, seenOf, type ThingRef } from '../shared/ability-card.js';
import type { ChatCardEntry, ChatNewsMeta } from '../shared/chat-note.js';
import { cardData } from './card-data.js';
import { el } from './dom.js';
import { unnamedIn } from './named-in.js';
import { buttonOf } from './report-form.js';

export const ABILITY_RENDERER = 'assistant.ability';
export const THING_RENDERER = 'assistant.thing';

export interface AbilityCardData {
  readonly chat: string;
  readonly card: ChatCardEntry;
}

const NEWS_ICON: Readonly<Record<ChatNewsMeta['why'], string>> = { waits: 'bell', broken: 'triangle-alert', done: 'circle-check' };

/** A thing's row; `why`: she speaks of it by herself. */
interface ThingRowData extends ThingRef {
  readonly why?: ChatNewsMeta['why'];
}

type CardApi = Pick<DreyPluginApi, 'backend' | 'i18n' | 'ui'>;

/** The cards of an answer's calls, and one row for each thing they name. */
export function abilityCards({ id, chat, turn }: ModelTurn): ConversationCard[] {
  const cards = turn.tool.flatMap((entry): ConversationCard[] => {
    if (entry.kind !== 'card') {
      return [];
    }
    const data: AbilityCardData = { chat, card: entry };
    return [{ id: `${id}.ability-${entry.ask.id}`, kind: 'card', text: entry.ask.title, asks: entry.state === 'open', render: { renderer: ABILITY_RENDERER, data } }];
  });
  const things = new Map<string, ConversationCard>();
  for (const entry of turn.tool) {
    const done = entry.kind === 'call' || entry.kind === 'card' ? entry.done : undefined;
    for (const shown of done?.shows ?? []) {
      const data: ThingRef = { ability: done!.ability, id: shown };
      const key = JSON.stringify([data.ability, data.id]);
      things.set(key, { id: `${id}.thing-${key}`, kind: 'card', text: '', asks: false, render: { renderer: THING_RENDERER, data } });
    }
  }
  return [...cards, ...things.values()];
}

/** A row for each thing she speaks of by herself. */
export const newsCards = ({ id, turn }: ModelTurn): ConversationCard[] =>
  (turn.meta.news ?? []).map(({ ability, id: thing, why }, at) => {
    const data: ThingRowData = { ability, id: thing, why };
    return { id: `${id}.news${at}`, kind: 'card', text: '', asks: false, render: { renderer: THING_RENDERER, data } };
  });

/** The input as rows of name and value, but for what the title says: the click runs exactly this. */
function inputRows({ args, title, button }: ChatCardEntry['ask']): HTMLElement | null {
  const names = button === undefined ? Object.keys(args) : unnamedIn(title, args); // the tool's own title says nothing of this call
  if (names.length === 0) {
    return null;
  }
  const list = el('dl', 'ability-input');
  for (const name of names) {
    const value = args[name];
    list.append(el('dt', '', shown(name)), el('dd', '', shown(typeof value === 'string' ? value : JSON.stringify(value, null, 2))));
  }
  return list;
}

const shown = (words: string): string => words.split('\n').map(withNamedSigns).join('\n');

const REFUSED: Readonly<Record<'gone' | 'workspace' | 'private' | 'input', MessageKey>> = {
  gone: 'assistant.ability.gone',
  workspace: 'assistant.ability.workspace',
  private: 'assistant.ability.private',
  input: 'assistant.ability.input',
};

/** What a settled card says of its call. */
function outcome(t: DreyPluginApi['i18n']['t'], { state, answer, done }: ChatCardEntry): string {
  switch (state) {
    case 'done':
      return done?.brief === undefined ? t('assistant.ability.done') : shown(done.brief);
    case 'failed': {
      const reason = (answer ?? '').replace(/^Error:\s*/, '');
      return reason === '' || reason.startsWith('<') ? t('assistant.ability.failed') : t('assistant.ability.failed_because', { reason: shown(reason) });
    }
    case 'declined':
      return t('assistant.ability.discarded');
    default:
      return t('assistant.ability.unsure');
  }
}

/** The cards of the session: which calls run, and what went otherwise at the last click. */
export class AbilityCardViews {
  private readonly running = new Set<string>();
  private readonly problems = new Map<string, string>();
  /** Calls main said do not run, though the note says so still. */
  private readonly ended = new Set<string>();
  /** The cards and rows on screen, each with how it is read again. */
  private readonly onScreen = new Set<() => void>();

  constructor(private readonly api: CardApi) {
    api.backend.on(THINGS_CHANGED, () => [...this.onScreen].forEach((read) => read()));
  }

  renderers(targets: readonly string[]): ConversationCardRenderer[] {
    return [
      {
        id: ABILITY_RENDERER,
        targets,
        version: (card) => {
          const key = keyOf(refOf(cardData('ability', card)));
          return JSON.stringify([this.running.has(key), this.ended.has(key), this.problems.get(key) ?? '']);
        },
        draw: (card, context) => this.draw(cardData('ability', card), context),
      },
      { id: THING_RENDERER, targets, draw: (card) => this.thing(cardData('thing', card)) },
    ];
  }

  private draw(data: AbilityCardData, context: ConversationCardContext): ConversationCardDrawn {
    const { t } = this.api.i18n;
    const { card } = data;
    const { ask } = card;
    const ref = refOf(data);
    const key = keyOf(ref);
    const runs = this.running.has(key) || (card.state === 'running' && !this.ended.has(key));
    const box = el('div', 'report-card ability-card');
    const line = (words: string, look = 'report-note'): HTMLElement => el('p', look, words);
    box.append(el('div', 'report-title', shown(ask.title)));
    if (ask.text !== undefined) {
      box.append(line(shown(ask.text), 'ability-text'));
    }
    const input = inputRows(ask);
    if (input !== null) {
      box.append(input);
    }
    const open = card.state === 'open' && !runs;
    if (open) {
      const source = shown(ask.source);
      const says = [
        ...(ask.does === 'deletes' ? [t('assistant.ability.deletes', { source })] : []),
        ...(ask.outside === 'world' ? [t('assistant.ability.world', { source })] : []),
        // A title that names all of it says already what is handed over.
        ...(ask.outside === 'model' && input !== null ? [t('assistant.ability.model', { source })] : []),
        ...(ask.foreign.length === 0 ? [] : [t('assistant.report.foreign', { sources: shown(ask.foreign.join(', ')) })]),
      ];
      if (says.length > 0) {
        box.append(line(says.join(' ')));
      }
    } else {
      const said = line(runs ? t('assistant.ability.running') : outcome(t, card));
      said.setAttribute('role', 'status');
      box.append(said);
    }
    const problem = this.problems.get(key);
    if (open && problem !== undefined) {
      const said = line(problem, 'report-problem status-error');
      said.setAttribute('role', 'alert');
      box.append(said);
    }
    if (open || runs) {
      box.append(this.buttons(ask, ref, runs, context));
    }
    const look = (): void => void this.look(ref, context);
    if (card.state === 'running' && !this.running.has(key) && !this.ended.has(key)) {
      look();
      this.onScreen.add(look);
    }
    return { node: box, destroy: () => void this.onScreen.delete(look) };
  }

  private buttons(ask: ChatCardEntry['ask'], ref: CardRef, runs: boolean, context: ConversationCardContext): HTMLElement {
    const { t } = this.api.i18n;
    const actions = el('div', 'view-card-actions');
    if (runs) {
      const stop = buttonOf(t('assistant.ability.stop'), () => {
        stop.disabled = true;
        void this.api.backend.invoke(ABILITY_IPC.stop, ref).catch(() => (stop.disabled = false));
      });
      actions.append(stop);
      return actions;
    }
    const discard = buttonOf(t('assistant.ability.discard'), () => {
      discard.disabled = run.disabled = true;
      void this.api.backend
        .invoke(ABILITY_IPC.discard, ref)
        .catch((error: unknown) => void this.problems.set(keyOf(ref), ipcErrorMessage(error)))
        .finally(() => this.reread(context));
    });
    const run = buttonOf(ask.button === undefined ? t('assistant.ability.run') : shown(ask.button), () => void this.press({ ...ref, seen: seenOf(ask) }, context));
    run.classList.add('primary');
    actions.append(discard, run);
    return actions;
  }

  private async press({ seen, ...ref }: PressRef, context: ConversationCardContext): Promise<void> {
    const key = keyOf(ref);
    if (this.running.has(key)) {
      return;
    }
    this.running.add(key);
    this.problems.delete(key);
    context.rerender();
    try {
      const pressed = (await this.api.backend.invoke(ABILITY_IPC.press, { ...ref, seen })) as CardPressed;
      const problem = this.problemOf(pressed);
      if (problem !== null) {
        this.problems.set(key, problem);
      }
    } catch (error) {
      this.problems.set(key, ipcErrorMessage(error));
    }
    this.running.delete(key);
    this.reread(context);
  }

  private problemOf(pressed: CardPressed): string | null {
    const { t } = this.api.i18n;
    switch (pressed.kind) {
      case 'changed':
        return t('assistant.ability.changed');
      case 'refused':
        return pressed.why === 'said' || pressed.why === 'desk' ? shown(pressed.text ?? t('assistant.ability.failed')) : t(REFUSED[pressed.why]);
      default:
        return null;
    }
  }

  /** Whether a call that the note says runs still does; if not, the note says by now what came of it. */
  private async look(ref: CardRef, context: ConversationCardContext): Promise<void> {
    const runs = await this.api.backend.invoke(ABILITY_IPC.look, ref).catch(() => true);
    if (runs !== true && !this.ended.has(keyOf(ref))) {
      this.ended.add(keyOf(ref));
      this.reread(context);
    }
  }

  private reread(context: ConversationCardContext): void {
    void context
      .act('reread')
      .catch(() => undefined)
      .finally(() => context.rerender());
  }

  /** A row for a thing: hidden until it is read, and where it is gone. */
  private thing({ why, ...ref }: ThingRowData): ConversationCardDrawn {
    const row = el('button', 'report-filed ability-thing') as HTMLButtonElement;
    row.type = 'button';
    row.hidden = true;
    row.addEventListener('click', () => void this.api.backend.invoke(ABILITY_IPC.openThing, ref).catch(() => undefined));
    let looks = 0;
    const read = (): void => {
      const look = ++looks;
      void this.api.backend.invoke(ABILITY_IPC.thing, ref).then(
        (found) => {
          if (look === looks) {
            this.fill(row, found as AbilityThing | null, why);
          }
        },
        () => undefined, // the last known state stands
      );
    };
    read();
    this.onScreen.add(read);
    return { node: row, destroy: () => void this.onScreen.delete(read) };
  }

  private fill(row: HTMLElement, thing: AbilityThing | null, why: ThingRowData['why']): void {
    row.hidden = thing === null;
    if (thing !== null) {
      row.replaceChildren(this.api.ui.icon(why === undefined ? 'layers' : NEWS_ICON[why]), el('span', 'ability-thing-title', shown(thing.title)), el('span', 'ability-thing-state', shown(thing.state ?? '')));
    }
  }
}

const refOf = ({ chat, card }: AbilityCardData): CardRef => ({ chat, id: card.ask.id });
const keyOf = ({ chat, id }: CardRef): string => JSON.stringify([chat, id]);
