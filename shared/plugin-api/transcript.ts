/**
 * The chat transcript (SDK 1.74, ADR-0110): the one component every
 * conversation surface draws its thread with — the Assistant, a ticket's
 * run stream, later Mission Control and a persona 1:1. The host owns the
 * look and the DOM; a plugin hands it a list of generic entries and gets a
 * handle back (`api.ui.createTranscript`).
 *
 * The entries know no tickets, runs or personas: a user message, the
 * model's reply (Markdown), its thinking (foldable, streamed), a tool call
 * as one quiet row (time · dot · name · target · short result), a fold of
 * several entries, the end of a turn, a notice, an action card and — the
 * escape hatch for a block only its plugin can draw — a custom node.
 *
 * `update` is called with the whole list every time. An entry keeps its
 * drawn node while its `key` and its data are unchanged, so a fold the
 * reader opened stays open; a thinking entry whose text grows is updated in
 * place (its fold and scroll position survive the stream).
 *
 * SDK 1.75 (req-392): `look: 'chat'` sets a conversation for reading (the
 * Assistant's variant A+) instead of the run view's dense stream. A message
 * (`user`, `reply`) shows its `time`, or the time of day of its `at`, in the
 * quiet line under it.
 *
 * SDK 1.91 (req-528): an optional `at` beside `time`. The chat look draws a quiet
 * day label above the first entry of each new local day — *Today*, *Yesterday*,
 * else weekday and date — and none above a chat that started today.
 */

/** A button on an entry: an icon-only control, or a labelled one on a card. */
export interface TranscriptAction {
  /** Stable among the entry's actions. */
  readonly id: string;
  /** The words of a labelled button; the tooltip and accessible name of an icon-only one. */
  readonly label: string;
  /** An icon of the host's set (as for `ui.icon`): the button shows the icon only. */
  readonly icon?: string;
  readonly disabled?: boolean;
  /** The card's main answer (filled). */
  readonly primary?: boolean;
  readonly run: () => void;
}

/**
 * An image a message carries: a vault file (`path`, vault-relative, in
 * `vaultId` or the active vault) that the host turns into a URL the page
 * may load, or a `src` it may load as it is (`data:`, `https:`).
 */
export interface TranscriptImage {
  readonly path?: string;
  readonly vaultId?: string;
  readonly src?: string;
  readonly alt: string;
  /** Tooltip, typically the vault path. */
  readonly title?: string;
  /** A click on the image (e.g. open it in a tab). */
  readonly open?: () => void;
}

/** A file a message links to, drawn as a small chip. */
export interface TranscriptAttachment {
  readonly label: string;
  readonly title?: string;
  readonly open?: () => void;
}

/**
 * What a tool call is doing. `locked` (SDK 1.139, req-819): a gate refused the call — the row carries a lock for
 * its dot and `result` (the reason) in the quiet ink; a refusal, never drawn as a failure.
 */
export type TranscriptToolState = 'called' | 'running' | 'done' | 'failed' | 'locked';

/** One tool call as data. */
export interface TranscriptTool {
  /** The tool's display name (`Read`, `Edit`). */
  readonly name: string;
  readonly state: TranscriptToolState;
  /** What it was called on (a path, a command); muted mono. */
  readonly target?: string;
  /** The full target, when `target` is shortened. */
  readonly targetTitle?: string;
  /** The short outcome after the dash. */
  readonly result?: string;
  /** The full outcome, when `result` is shortened. */
  readonly resultTitle?: string;
  /** `run` puts ▶ before the name, `edit` puts ✎ and the edit colour. */
  readonly glyph?: 'run' | 'edit';
  /** An edit's line counts: `+4 −1`. */
  readonly changes?: { readonly added: number; readonly removed: number };
  /** A running call's start (ms since the epoch): the row ticks `running · 0:42`. */
  readonly startedAt?: number;
  /** A clock label in front of the row (`09:12`). */
  readonly time?: string;
  /** When the call ran, ISO 8601: a top-level row's day label (SDK 1.91, req-528). */
  readonly at?: string;
  /** Text shown under the row when the reader unfolds it (arguments, the whole result). */
  readonly detail?: string;
  /**
   * The row's icon, one of the host's set (as for `ui.icon`) — `file-text` for a read,
   * `search`, `pencil` (SDK 1.79, req-417). Absent: the host picks one from `glyph`.
   */
  readonly icon?: string;
  /**
   * A note the call showed (SDK 1.79, req-417): unfolded, the row opens it in the read-only
   * Markdown editor in Source mode, in a card with its name and Copy, mounted only while
   * open. Wins over `detail`. `firstLine` numbers the gutter from where the text starts.
   */
  readonly note?: { readonly name: string; readonly text: string; readonly firstLine?: number };
  /** A press on the row opens the owner's list of blocked sites (SDK 1.246); the host does it, no plugin gets at the file. */
  readonly opens?: 'blocked-sites';
  /** The pictures a model was shown by this call (SDK 1.252, ADR-0186): small, under the row, folded or not. One that does not load is not drawn. */
  readonly pictures?: readonly { readonly src: string; readonly alt: string }[];
}

/** One entry of the transcript. `key` is unique in the list and stable across updates. */
export type TranscriptEntry =
  | {
      readonly kind: 'user';
      readonly key: string;
      /** The words as Markdown; `text` instead draws them plain (line breaks kept). */
      readonly markdown?: string;
      readonly text?: string;
      /** A clock label (`09:12`): the message shows it first in the quiet line under it (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
      readonly images?: readonly TranscriptImage[];
      readonly attachments?: readonly TranscriptAttachment[];
      /** Icon buttons under the message (copy, replay). */
      readonly actions?: readonly TranscriptAction[];
    }
  | {
      readonly kind: 'reply';
      readonly key: string;
      readonly markdown: string;
      /** SDK 1.275: `markdown` is no Markdown and is drawn as it stands. */
      readonly plain?: true;
      /** Still streaming: the working mark follows the last block. */
      readonly live?: boolean;
      /**
       * A muted tail after the reply's buttons (`glm-5.3-flash · 09:12`); the chat look shows
       * it only while the pointer is over the reply (SDK 1.81, req-423).
       */
      readonly meta?: string;
      /**
       * Draws the muted tail in place of `meta`'s text (SDK 1.143, req-848): a usage line with its hover record.
       * `meta` stays its text and what makes the entry draw again; shown, like `meta`, only under the pointer.
       */
      readonly metaNode?: () => HTMLElement;
      /** A clock label (`09:12`): it leads the quiet line under the answer, before `meta` (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
      /** Icon buttons under the reply (copy, insert). */
      readonly actions?: readonly TranscriptAction[];
    }
  | {
      readonly kind: 'thinking';
      readonly key: string;
      /** The thought as Markdown; it may grow while `live`. */
      readonly text: string;
      readonly live?: boolean;
      /** Unfolded until the reader folds it. Default folded. */
      readonly open?: boolean;
      /** How long it took (`4s`), muted after the label (SDK 1.81, req-423). */
      readonly duration?: string;
      /** A clock label (`09:12`); not drawn since the time column left (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
    }
  | {
      readonly kind: 'tool';
      readonly key: string;
      readonly tool: TranscriptTool;
      /**
       * What a click on the row does (SDK 1.108, D-153): the row becomes a control — pointer, hover fill,
       * Enter and Space, `label` as its tooltip and accessible name — and a click runs it. Only a row that
       * unfolds nothing (no `detail`, no `note`) takes one; absent, the row is plain text and looks it.
       */
      readonly action?: TranscriptAction;
      /**
       * One of the turn's own steps (SDK 1.143, req-848): the chat look folds a run of steps, step folds and thinking
       * into one quiet line before the answer (*Thought · 4 steps*), live while it runs. A row that is no step of the
       * turn (an engine event) leaves it out.
       */
      readonly step?: boolean;
    }
  | {
      readonly kind: 'fold';
      readonly key: string;
      /** The summary (`4 tool calls`, `2 reads · 1 edit`). */
      readonly label: string;
      /** A warning after the label (`1 failed`). */
      readonly alert?: string;
      /** A muted tail after the label (the last call). */
      readonly hint?: string;
      /** Unfolded until the reader folds it. */
      readonly open?: boolean;
      /** How long the folded work took (`6s`), muted after the label (SDK 1.81, req-423). */
      readonly duration?: string;
      /** Drawn indented under the summary. A fold inside a fold is not supported. */
      readonly entries: readonly TranscriptEntry[];
      /** The turn's own tool calls (SDK 1.143, req-848): folded with the turn's thinking into its one line, as `tool.step`. */
      readonly steps?: boolean;
      /** With `steps`: the skills the answer was given, named in that line (SDK 1.250). */
      readonly skills?: readonly string[];
      /** A clock label (`09:12`); not drawn since the time column left (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
    }
  | {
      /**
       * SDK 1.239 (ADR-0166): what earlier work learned, as the answer after it was given it: a quiet line that opens to
       * the lines, in the wording that was sent. No items: only the label.
       */
      readonly kind: 'given';
      readonly key: string;
      /** The line's words (`Given 2 memories`). */
      readonly label: string;
      /** `text` is Markdown; `from` says where it comes from, muted under it. */
      readonly items: readonly { readonly text: string; readonly from: string }[];
      /** When it was said, ISO 8601: the chat look's day labels. */
      readonly at?: string;
    }
  | {
      readonly kind: 'turn-end';
      readonly key: string;
      /** The words in the rule (`✓ Turn finished`). */
      readonly label: string;
      /** `paused` draws the label muted instead of green. */
      readonly tone?: 'done' | 'paused';
      /** A closing text under the rule. */
      readonly markdown?: string;
      /** A clock label (`09:12`); not drawn since the time column left (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
    }
  | {
      readonly kind: 'notice';
      readonly key: string;
      readonly text: string;
      /**
       * SDK 1.278: `name` is who speaks, above his words. `quiet` is one muted line cut at the width; the others wrap. `working` is the line of a
       * running turn, led by the accent dot (SDK 1.81, req-423). Default `info`.
       */
      readonly tone?: 'name' | 'quiet' | 'info' | 'warn' | 'error' | 'working';
      /**
       * A `working` notice's start (ms since the epoch, SDK 1.143, req-848): the chat look's turn line takes the
       * notice in and its clock counts from here; absent, from when the line first showed.
       */
      readonly since?: number;
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
      /** A click on the notice dismisses it. */
      readonly dismiss?: () => void;
      /** Buttons at the notice's end (`Cancel`). */
      readonly actions?: readonly TranscriptAction[];
    }
  | {
      readonly kind: 'error';
      readonly key: string;
      /** The bold lead (`Error`). */
      readonly label: string;
      readonly text: string;
    }
  | {
      readonly kind: 'details';
      readonly key: string;
      /** The summary of a folded block of raw text (`Diagnostics`). */
      readonly label: string;
      readonly text: string;
    }
  | {
      readonly kind: 'card';
      readonly key: string;
      readonly title?: string;
      /** The card's text as Markdown. */
      readonly markdown?: string;
      /**
       * `open` shows the actions; `done` (confirmed or dismissed) hides
       * them and shows `note`; `superseded` strikes the card through, with
       * no buttons, and `note` names what replaced it.
       */
      readonly state: 'open' | 'done' | 'superseded';
      readonly note?: string;
      readonly actions?: readonly TranscriptAction[];
      /** Extra content of the plugin's own between the text and the buttons (figures, a reply field). */
      readonly body?: () => HTMLElement;
      /** A clock label (`09:12`); not drawn since the time column left (SDK 1.138, req-809). */
      readonly time?: string;
      /** When it was said, ISO 8601 (`2026-11-24T09:12:04`, local unless it has an offset): the chat look's day labels (SDK 1.91, req-528). */
      readonly at?: string;
    }
  | {
      readonly kind: 'custom';
      readonly key: string;
      /** Changes whenever `render` would draw differently. */
      readonly version: string;
      readonly render: () => HTMLElement;
    };

/** Options of `ui.createTranscript`. */
export interface TranscriptOptions {
  /** Shown while the list is empty. */
  readonly emptyText?: string;
  /**
   * The plain-text runs of the Markdown through a plugin's own inline
   * grammar (wikilinks, vault paths as links); code, bold and italic stay
   * the host's.
   */
  readonly inline?: (text: string) => Node[];
  /**
   * `stream` (the default) is the run view's dense look; `chat` sets a
   * conversation for reading — 15 px text at a 90ch measure (req-443), the user's
   * words in a tinted block, quiet tool rows, flat cards (SDK 1.75).
   */
  readonly look?: 'stream' | 'chat';
}

/** A mounted transcript. */
export interface TranscriptHandle {
  /** Mount it; it fills its parent's height, scrolls by itself and follows new output while the reader sits at the bottom. */
  readonly element: HTMLElement;
  /** Draws the list; unchanged entries keep their nodes. */
  update(entries: readonly TranscriptEntry[]): void;
  /** Scrolls to the newest entry and follows it again. */
  scrollToEnd(): void;
  /** Stops the running-clock timer; call when the host view goes away. */
  dispose(): void;
}
