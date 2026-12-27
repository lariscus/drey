/**
 * The small question under an answer: where a report goes, and under which name. It shows no text of the report. The same
 * card stands, shut, under every other answer for *Save as note*; a long one that reads like a report shows that button.
 */
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import { EDIT_PROPOSAL_MARKER, type ChatReportEntry } from '../shared/chat-note.js';
import { folderOf, looksLikeReport, nameOf, type ReportRef } from '../shared/report.js';
import { cardData } from './card-data.js';
import { el } from './dom.js';
import { buttonOf, ReportForm } from './report-form.js';
import { ReportModel } from './report-model.js';

export const REPORT_RENDERER = 'assistant.report';
/** The marker in the card's id after its answer's. */
const REPORT_CARD = '.report';
/** The button of a message that opens the question for it. */
export const SAVE_ACTION = 'save-note';

/** `offered`: *Save as note* is shown without hovering. `filed`: the note it became. */
export interface ReportCardData extends ReportRef {
  readonly offered: boolean;
  readonly filed?: { readonly vaultId: string; readonly path: string };
}

const isReport = (entry: { readonly kind: string }): entry is ChatReportEntry => entry.kind === 'report';

/** Whether the words of an answer can be saved as a note: it has some, and none of it is a report already asked about. */
export function savable({ turn }: ModelTurn): boolean {
  return turn.text.trim() !== '' && !turn.text.startsWith(EDIT_PROPOSAL_MARKER) && !turn.tool.some((entry) => isReport(entry) && entry.state !== 'kept');
}

const card = (id: string, data: ReportCardData, asks: boolean): ConversationCard => ({ id, kind: 'card', text: data.filed?.path ?? '', asks, render: { renderer: REPORT_RENDERER, data } });

/** The cards of an answer's reports. */
export function reportCards({ id, chat, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.filter(isReport).flatMap((entry): ConversationCard[] => {
    if (entry.state === 'kept') {
      return [];
    }
    const filed = { vaultId: entry.vault, path: entry.path };
    // The base's line of a changed note names a note the report was added to, with its Undo.
    if (entry.state === 'filed' && turn.tool.some((one) => one.kind === 'written' && one.step !== undefined && one.vault === entry.vault && one.path === entry.path)) {
      return [];
    }
    return [card(`${id}${REPORT_CARD}-${entry.id}`, { chat, at: { id: entry.id }, offered: true, ...(entry.state === 'filed' ? { filed } : {}) }, entry.state !== 'filed')];
  });
}

/** The shut card of an answer that can be saved. It stands last, so nothing under the answer moves for it. */
export function saveCards(at: ModelTurn): ConversationCard[] {
  const { id, chat, turn } = at;
  const index = /#t(\d+)$/.exec(id)?.[1];
  return !savable(at) || index === undefined ? [] : [card(`${id}${REPORT_CARD}`, { chat, at: { turn: Number(index), text: turn.text }, offered: looksLikeReport(turn) }, false)];
}

type CardApi = Pick<DreyPluginApi, 'backend' | 'documents' | 'i18n' | 'ui'>;

/** The questions of the session, and what a message's button opens. */
export class ReportCards {
  private readonly models = new Map<string, ReportModel>();
  private readonly drawn = new Map<string, ReportModel>();

  constructor(private readonly api: CardApi) {}

  /** *Save as note* on the message `messageId`: the question opens under it. */
  save(messageId: string): void {
    void this.drawn.get(`${messageId.replace(/\.a$/, '')}${REPORT_CARD}`)?.open();
  }

  renderer(targets: readonly string[]): ConversationCardRenderer {
    return { id: REPORT_RENDERER, targets, draw: (one, context) => this.draw(one, context) };
  }

  private draw(one: ConversationCard, context: ConversationCardContext): ConversationCardDrawn {
    const data = cardData('report', one);
    if (data.filed !== undefined) {
      return { node: filedLine(this.api, data.filed) };
    }
    const model = this.modelOf(data, context);
    this.drawn.set(one.id, model);
    const view = new ReportView(this.api, model, data.offered);
    if (!model.answer) {
      void model.open();
    }
    return {
      node: view.node,
      destroy: () => {
        view.destroy();
        if (this.drawn.get(one.id) === model) {
          this.drawn.delete(one.id);
        }
      },
    };
  }

  private modelOf({ chat, at }: ReportCardData, context: ConversationCardContext): ReportModel {
    const key = JSON.stringify([chat, at]);
    const model = this.models.get(key) ?? new ReportModel(this.api, { chat, at }, () => void context.act('reread').catch(() => undefined));
    this.models.set(key, model);
    return model;
  }
}

/** The note a report became; a click opens it. */
function filedLine(api: CardApi, place: { readonly vaultId: string; readonly path: string }): HTMLElement {
  const line = el('button', 'report-filed') as HTMLButtonElement;
  line.type = 'button';
  line.title = api.i18n.t('assistant.report.open', { path: place.path });
  line.append(api.ui.icon('file-text'), el('span', 'report-filed-name', nameOf(place.path)), el('span', 'report-filed-folder', folderOf(place.path)));
  line.addEventListener('click', () => void api.documents.open(place.path, undefined, { vaultId: place.vaultId }));
  return line;
}

/** One drawn card. It changes in place, so the field keeps the caret while the name is looked at. */
class ReportView {
  readonly node = el('div', 'report-slot');
  private readonly off: () => void;
  private form: ReportForm | null = null;
  private drawnAs = '';

  constructor(
    private readonly api: CardApi,
    private readonly model: ReportModel,
    private readonly offered: boolean,
  ) {
    this.off = model.subscribe(() => this.update());
    this.update();
  }

  destroy(): void {
    this.off();
  }

  private update(): void {
    const { model } = this;
    const as = model.phase === 'ready' || model.phase === 'busy' ? 'form' : model.phase;
    if (as !== this.drawnAs) {
      const opened = as === 'form' && this.drawnAs === 'loading' && model.answer;
      this.drawnAs = as;
      this.form = as === 'form' ? new ReportForm(this.api, model) : null;
      this.node.replaceChildren(...this.parts());
      this.node.hidden = this.node.childElementCount === 0;
      if (opened) {
        this.node.scrollIntoView?.({ block: 'nearest' });
        this.form?.focus();
      }
    }
    this.form?.update();
  }

  private parts(): HTMLElement[] {
    const { api, model } = this;
    if (this.form !== null) {
      return [this.form.node];
    }
    if (model.phase === 'filed' && model.filed !== null) {
      return [filedLine(api, model.filed), ...(model.problem === null ? [] : [el('p', 'report-note', model.problem)])];
    }
    return model.phase === 'shut' && this.offered ? [this.saveButton()] : [];
  }

  private saveButton(): HTMLElement {
    const button = buttonOf(this.api.i18n.t('assistant.report.save'), () => void this.model.open());
    button.classList.add('report-save');
    button.prepend(this.api.ui.icon('save'));
    return button;
  }
}
