/**
 * `file_report`: the model hands over a report it wrote for the owner to keep, with the folder and the name it proposes.
 * The call writes nothing and returns at once; a card under the answer asks him where it goes, and until he says it the
 * chat's note holds the text (`shared/conversation/chat-note/report.ts`). A name that is taken is an error the model
 * answers with another one, so no report ever stands for a note that is there.
 */
import type { FilingPlace, NoteFilingApi } from '../../../shared/plugin-api';
import type { ToolSpec } from '../../../shared/llm';
import type { ChatReportEntry, ChatToolEntry } from '../shared/chat-note.js';

export const FILE_REPORT_TOOL = 'file_report';

/** How many reports one answer may hand over. */
export const REPORTS_MAX = 3;
const WHY_MAX = 200;

export const FILE_REPORT_SPEC: ToolSpec = {
  name: FILE_REPORT_TOOL,
  description:
    'Hand over a finished report, overview, comparison or other piece of work the owner wants to keep. It becomes a new note: Drey asks him under your answer where it goes, with the folder and the name you give here as the suggestion. ' +
    'It never replaces a note. Pass the whole text at once; nobody writes it a second time.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'The path you suggest, inside the vault: an existing folder that fits and a file name, such as Research/Models/Local models.md. A folder that does not exist yet is made with the note.' },
      text: { type: 'string', description: 'The whole report in Markdown, with a title and its sources as links.' },
      why: { type: 'string', description: "One short sentence in the owner's language: why it belongs in this folder." },
      vault: { type: 'string', description: 'The vault, when there are several; the active one otherwise.' },
    },
    required: ['path', 'text', 'why'],
  },
};

export interface ReportToolDeps {
  readonly filing: Pick<NoteFilingApi, 'check'>;
  readonly mayReadPrivate: boolean;
  readonly vaults: readonly { readonly id: string; readonly name: string; readonly active: boolean }[];
  /** Makes the ids of this answer's reports its own in the chat. */
  readonly turn: string;
}

/** What stands in the chat's note in place of a text its report line holds already. */
const TEXT_KEPT = '[the report, kept with this answer]';

type Asked = { readonly place: FilingPlace; readonly text: string; readonly why: string };

const line = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function argsOf(argsJson: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(argsJson);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The reports one answer hands over. */
export class ReportDesk {
  private readonly reports: ChatReportEntry[] = [];

  constructor(private readonly deps: ReportToolDeps) {}

  /** The lines the chat's note keeps. */
  entries(): readonly ChatReportEntry[] {
    return this.reports;
  }

  /** One call; the answer the model reads. */
  async run(argsJson: string): Promise<string> {
    const asked = this.askOf(argsJson);
    if (typeof asked === 'string') {
      return asked;
    }
    const state = await this.deps.filing.check(asked.place, { mayReadPrivate: this.deps.mayReadPrivate });
    switch (state) {
      case 'taken':
        return `Error: there is a note at ${asked.place.path} already, and a report never replaces one. Call again with another file name. Nothing was handed over.`;
      case 'closed':
        return `Error: nothing can be filed at ${asked.place.path}: the folder is closed to you or belongs to the app. Call again with another folder. Nothing was handed over.`;
      case 'invalid':
        return `Error: ${asked.place.path} is no path a note can have. Leave out < > : " | ? * and call again. Nothing was handed over.`;
      case 'free':
        return this.take(asked);
    }
  }

  /** The turn's record with each report's text once: in its own line, not in the call that brought it. */
  withoutTexts(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
    if (this.reports.length === 0) {
      return [...entries];
    }
    return entries.map((entry) => {
      if (entry.kind !== 'call' || entry.name !== FILE_REPORT_TOOL) {
        return entry;
      }
      const args = typeof entry.arguments === 'string' ? argsOf(entry.arguments) : (entry.arguments as Record<string, unknown>);
      return args === null ? entry : { ...entry, arguments: JSON.stringify({ ...args, text: TEXT_KEPT }) };
    });
  }

  /** Handed over; a second report for the same place is the better version of the first. */
  private take({ place, text, why }: Asked): string {
    const at = this.reports.findIndex((one) => one.vault === place.vaultId && one.path.toLowerCase() === place.path.toLowerCase());
    if (at < 0 && this.reports.length >= REPORTS_MAX) {
      return `Error: this answer has handed over ${REPORTS_MAX} reports already. Nothing was handed over.`;
    }
    const id = at < 0 ? `${this.deps.turn}-${this.reports.length + 1}` : this.reports[at]!.id;
    const entry: ChatReportEntry = { kind: 'report', id, vault: place.vaultId, path: place.path, ...(why === '' ? {} : { why }), text, state: 'open' };
    this.reports.splice(at < 0 ? this.reports.length : at, 1, entry);
    return 'The report is handed over. Drey asks the owner under your answer where it goes, so do not ask him and do not say that it is filed. Now answer in at most five sentences with the main findings, without repeating the text.';
  }

  private askOf(argsJson: string): Asked | string {
    const args = argsOf(argsJson);
    if (args === null) {
      return 'Error: the arguments are not complete JSON; a long report may have been cut off. Call again with a shorter text. Nothing was handed over.';
    }
    const text = typeof args['text'] === 'string' ? args['text'].replace(/\r\n/g, '\n').trim() : '';
    if (text === '') {
      return 'Error: `text` is missing or empty: pass the whole report. Nothing was handed over.';
    }
    const place = this.placeOf(line(args['path']), line(args['vault']));
    return typeof place === 'string' ? place : { place, text, why: line(args['why']).slice(0, WHY_MAX) };
  }

  /** The vault and the path a call names; a listing names a file as `id:path`, and a model copies that. */
  private placeOf(raw: string, vault: string): FilingPlace | string {
    const { vaults } = this.deps;
    const colon = raw.indexOf(':');
    const label = colon > 0 && vaults.some((one) => one.id === raw.slice(0, colon)) ? raw.slice(0, colon) : '';
    const named = vault !== '' ? vault : label;
    const home = named === '' ? (vaults.find((one) => one.active) ?? vaults[0]) : vaults.find((one) => one.id === named || one.name === named);
    if (home === undefined) {
      return `Error: there is no vault "${named}" here. Pass one of: ${vaults.map((one) => one.id).join(', ')}. Nothing was handed over.`;
    }
    const path = (label === '' ? raw : raw.slice(colon + 1)).replace(/\\/g, '/').replace(/^[/\s]+/, '').replace(/\/{2,}/g, '/');
    if (path === '' || path.endsWith('/')) {
      return 'Error: `path` needs a file name, such as Research/Local models.md. Nothing was handed over.';
    }
    return { vaultId: home.id, path: /\.md$/i.test(path) ? path : `${path}.md` };
  }
}

/** What stands in the chat when the report is there and the model's own words are not. */
export const REPORT_READY = 'The report is ready.';
