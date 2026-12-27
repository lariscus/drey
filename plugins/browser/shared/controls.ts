/** What the two halves of the browser plugin tell each other about the fields and buttons of a page (ADR-0189). */

export type ControlKind = 'text' | 'search' | 'date' | 'number' | 'choice' | 'tick' | 'button';

export interface Control {
  readonly id: string;
  readonly kind: ControlKind;
  readonly label: string;
  /** What a button shows, where that is not its label. */
  readonly shown?: string;
  /** What stands in it now; of a secret one only whether anything does. */
  readonly now: string;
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
  readonly kind: 'tick' | 'field' | 'file' | 'hidden';
  readonly label: string;
  readonly value: string;
  /** It is not what it was when the page was first looked at. */
  readonly changed: boolean;
}

/** What a form sends besides the fields that can be seen. Marks of the page's own, which say nothing to a person, are counted. */
export interface Besides {
  readonly form: number;
  readonly named: readonly Beside[];
  readonly hidden: number;
  readonly hiddenChanged: number;
}

export interface Listed {
  readonly controls: readonly Control[];
  readonly besides: readonly Besides[];
  /** The forms with fields that are not in the list, because the page has too many; null: fields without a form. */
  readonly cut: readonly (number | null)[];
}

/** `type`: the letters go in now. `press`: it is turned by a press. */
export type Filling = 'done' | 'type' | 'press' | 'gone' | 'off' | 'no-option' | 'bad-value';
export type Place = { readonly x: number; readonly y: number } | 'gone' | 'off' | 'covered';
