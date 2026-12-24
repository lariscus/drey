/**
 * What a part of Drey Service shows of itself (SDK 1.217): in the service window, in the menu of the taskbar icon and
 * under Settings, Drey Service. The part says it all in its own words, from its own catalog; the shell draws it and
 * passes a choice back. It is asked every few seconds while somebody looks.
 *
 * All of it is optional. A part without a view has its components drawn by name, with the state the shell knows.
 *
 * The shell checks what it gets (`packages/drey-service/src/part-view-parser.ts`): a piece that is not as written here, a
 * row of a component that is not the part's own, and what is over a limit are left out or cut, and the log says it once;
 * the rest is drawn. The limits: 20 blocks of 100 rows, 100 places in a row, 20 menu entries with 50 choices each, 200
 * characters for a label, 500 for a line and 2000 for a question, 20 notices. While the answer takes longer than 5 seconds or fails,
 * the last good view stands; a part whose answer hangs is asked again after a minute.
 */
import type { ComponentAction } from './service-part';

/** A component's row under Settings, Drey Service. */
export interface ServiceSettingsRow {
  /** The line under the name; a failed component shows why it failed instead. */
  readonly about?: string;
  /** The state in words; absent: the shell's own word for it. */
  readonly state?: string;
  readonly actions: readonly ComponentAction[];
}

/** A component's row in the window. The dot before it follows the state of its `ServiceComponentRow`. */
export interface ServiceRowView {
  /** The component for the owner, wherever he meets it: the rows, the log's filter, the icon's "… failed". */
  readonly label: string;
  /** The line under the name. */
  readonly detail: string;
  /** The buttons, in order; one of them is an action of `RunningServicePart.control`. */
  readonly actions: readonly ComponentAction[];
  /** The log can be narrowed to its lines. */
  readonly log?: true;
  /** Null: no row under Settings. */
  readonly settings: ServiceSettingsRow | null;
}

/** A line of a block. With `places` it is a gauge: a dot per place, a bar and a mark; without them the words only. */
export interface ServiceBlockRow {
  readonly label: string;
  readonly text: string;
  /** `words` say it to who cannot see the dots. */
  readonly places?: { readonly busy: number; readonly total: number; readonly words: string };
  /** How full the bar is, 0 to 100; null or absent draws it empty. */
  readonly percent?: number | null;
  readonly mark?: { readonly text: string; readonly tone: 'good' | 'warn' | 'plain' };
}

/** A titled block below the components. */
export interface ServiceBlock {
  readonly title: string;
  readonly rows: readonly ServiceBlockRow[];
}

/** Something the owner can choose in the icon's menu. */
export interface ServiceMenuChoice {
  /** What `RunningServicePart.choose` is told; unique in the part. */
  readonly id: string;
  readonly label: string;
}

/** An entry of the icon's menu: something to do, or a submenu of which one choice holds. */
export interface ServiceMenuEntry extends ServiceMenuChoice {
  readonly enabled: boolean;
  /** The submenu; the entry itself is then never chosen. */
  readonly choices?: readonly (ServiceMenuChoice & { readonly checked: boolean })[];
  /**
   * Asked before it is done, by the shell and natively; for a submenu, before each of its choices. Without a yes the
   * service does not take the choice to the part.
   */
  readonly confirm?: { readonly message: string; readonly button: string };
}

export interface ServicePartLook {
  /** By component, in the order they are drawn. */
  readonly rows: Readonly<Record<string, ServiceRowView>>;
  readonly blocks?: readonly ServiceBlock[];
  readonly menu?: readonly ServiceMenuEntry[];
}

/**
 * Something new the owner should hear of while no Drey says it (SDK 1.229). The process of the icon shows it as a
 * notification of the operating system, without a sound, and each `id` once, also over its own restart. What a part lists
 * at the very first look counts as told. A click opens Drey.
 *
 * List it as long as it stands, and only what Drey itself has not told: what a window of Drey has shown must stay out
 * also after Drey closes, or it comes a second time. Without the icon (`service.trayIcon` off) there is no process and
 * no notification, nor in a Drey that was not installed. What is new meanwhile is shown once there is one.
 */
export interface ServiceNotice {
  /** One piece of news, never used for another; at most 100 characters. A key, not words of the owner, like `tag` and `open`. */
  readonly id: string;
  /** What it is about, at most 100 characters: a later notice with the same tag takes the place of the earlier one. */
  readonly tag: string;
  /** Everyone who sees the screen can read it, also over a locked one: no words of a private note here or in `body`. */
  readonly title: string;
  readonly body?: string;
  /**
   * What a click opens, a word only the part's own plugin understands (`ctx.app.onOpenRequest`): at most 200
   * characters, no control characters. One that is not usable is left out, and the click only brings Drey forward.
   */
  readonly open?: string;
}

export interface ServicePartView extends ServicePartLook {
  /** SDK 1.229: how many things wait for the owner; above 0 the dot of the icon says *needs you*. */
  readonly waiting?: number;
  /**
   * SDK 1.229: the news of the part, the newest first; empty while there is none, absent for a part that never has any.
   * The first 20 are taken. Of more than three new ones at one look, or of two with one tag, only the newest are shown;
   * the others count as told.
   */
  readonly notices?: readonly ServiceNotice[];
  /** What is drawn while the service is gone, a restart for one; absent: nothing of the part. */
  readonly gone?: ServicePartLook;
  /** The Sessions tab, for a part with `sessions`. */
  readonly sessions?: {
    /** The words for how many of the running ones are `counted`, `{count}` in place of the number. */
    readonly counted?: string;
    /** A sentence below a session: what becomes of a message sent here. */
    readonly note?: string;
  };
}

/** One line of a session's facts. */
export interface ServiceSessionFact {
  readonly label: string;
  readonly value: string;
}

/**
 * One session, a record of the part's sessions API (`ServicePartSessions`). The first block is what the window reads
 * itself; what only the part knows comes in words.
 */
export interface ServiceSession {
  readonly id: string;
  readonly state: 'starting' | 'running' | 'stopping' | 'done' | 'stopped' | 'failed' | 'detached';
  readonly pid: number | null;
  /** ISO, like every time here. */
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly lastActivity: string;
  /** Mid-turn or standing; null while nobody has said. */
  readonly turn: 'busy' | 'idle' | null;
  readonly turns: number | null;
  /** The owner has it in his own hands. */
  readonly held: boolean;
  /** The program that talks to the model, as it is called on the command line. */
  readonly provider: string;
  readonly model: string | null;
  /** The program's own name for the conversation. */
  readonly sessionRef: string | null;
  /** The folder it works in. */
  readonly folder: string;
  readonly tokensIn: number;
  readonly cacheReadTokens: number;
  readonly tokensOut: number;
  /** The model calls' own figures so far: they move within a turn, while the totals wait for its end. Null: no call reported any. */
  readonly callTokens: { readonly input: number; readonly cached: number; readonly output: number } | null;
  /** The context size last reported; null when none was. */
  readonly contextTokens: number | null;

  readonly title: string;
  /** One of those the list counts apart (`ServicePartView.sessions.counted`). */
  readonly counted: boolean;
  /** Behind its id and its pid. */
  readonly tags: readonly string[];
  /** Behind the window's own facts. */
  readonly facts: readonly ServiceSessionFact[];
  /** The same for the Process tab. */
  readonly process: readonly ServiceSessionFact[];
}
