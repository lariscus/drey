/** What the two halves of the browser plugin tell each other about the fields and buttons of a page (ADR-0189). */

export type ControlKind = 'text' | 'search' | 'date' | 'number' | 'choice' | 'tick' | 'button';

export interface Control {
  readonly id: string;
  readonly kind: ControlKind;
  readonly label: string;
  /** What stands in it now; of a secret one only whether anything does. */
  readonly now: string;
  readonly options?: readonly string[];
  /** The form it belongs to, counted within one list; null: none. */
  readonly form: number | null;
  readonly off: boolean;
  /** A password, a code or a payment detail. */
  readonly secret: boolean;
  /** A button whose form is posted, not only asked for with an address. */
  readonly posts: boolean;
}

/** `type`: the letters go in now. `press`: it is turned by a press. */
export type Filling = 'done' | 'type' | 'press' | 'gone' | 'off' | 'no-option' | 'bad-value';
export type Place = { readonly x: number; readonly y: number } | 'gone' | 'off' | 'covered';
