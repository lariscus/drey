/** What the two halves of the browser plugin tell each other about the fields and buttons of a page (ADR-0189). */

export type ControlKind = 'text' | 'search' | 'date' | 'number' | 'choice' | 'tick' | 'button';

export interface Control {
  readonly id: string;
  readonly kind: ControlKind;
  readonly label: string;
  /** What the page calls a field: its name and its id. */
  readonly names?: readonly string[];
  /** What a button shows, where that is not its label. */
  readonly shown?: string;
  /** The words of the line it stands in, of a button that is not the only one with its label. */
  readonly row?: string;
  /** What stands in it now; of a secret one only whether anything does. */
  readonly now: string;
  /** What stands in it is what the owner or the Assistant wrote there, since the page was first looked at. */
  readonly touched?: true;
  readonly options?: readonly string[];
  /** Its words are too long to be shown in full. */
  readonly long?: true;
  /** Of ticks that belong together only one is on. */
  readonly group?: string;
  /** It takes more than one line. */
  readonly lines?: true;
  /** The form it belongs to, counted within one list; null: none. */
  readonly form: number | null;
  readonly off: boolean;
  /** A password, a code or a payment detail. */
  readonly secret: boolean;
  /** A button whose form is posted, not only asked for with an address. */
  readonly posts: boolean;
  /** Where a button sends its form: the origin, or the scheme of an address that has none. */
  readonly to?: string;
}

/** Something a form sends that is no field to see. */
export interface Beside {
  /** The same as long as the page stands: its name, counted where a form has it more than once. */
  readonly id: string;
  readonly kind: 'tick' | 'field' | 'file' | 'hidden';
  readonly label: string;
  readonly value: string;
  /** It is not what it was when the page was first looked at. */
  readonly changed: boolean;
  /** Certainly a mark of the page's own, which says nothing to a person. */
  readonly mark: boolean;
}

/** A form of the page: where it goes, and what it sends besides the fields that can be seen. */
export interface Besides {
  readonly form: number;
  /** As with a button. */
  readonly to: string;
  readonly posts: boolean;
  readonly items: readonly Beside[];
}

/** A link that stays on the site of the page. */
export interface PageLink {
  readonly id: string;
  readonly label: string;
  /** Its whole address, which no model is told. */
  readonly address: string;
}

/** What becomes of links in a list: they are opened by their address, or pressed like buttons. Else they are left out. */
export type LinksAs = 'opened' | 'pressed';

export interface Listed {
  /** Only where links are opened. */
  readonly links?: readonly PageLink[];
  readonly controls: readonly Control[];
  readonly besides: readonly Besides[];
  /** The forms with fields that are not in the list, because the page has too many; null: fields without a form. */
  readonly cut: readonly (number | null)[];
}

/** `type`: the letters go in now. `press`: it is turned by a press. */
export type Filling = 'done' | 'type' | 'press' | 'gone' | 'off' | 'no-option' | 'bad-value';
export type Place = { readonly x: number; readonly y: number } | 'gone' | 'off' | 'covered';
