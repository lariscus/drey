/**
 * The page's half of reading a page for the Assistant (ADR-0177). The build makes one script of it, which the main
 * process runs in an isolated world: the page's scripts see neither it nor what it says. It takes what is shown and
 * changes nothing. What stands in a field is never taken, and no frame is entered.
 */
import { bodyOf, findIn } from './parts/dom.js';
import { shownHtml } from './parts/shown-html.js';
import { Typed } from './parts/typed.js';
import { isShown, textBelow } from './parts/words.js';

/** So much text is counted: a page with more does not only ask for something. */
const COUNTED = 2000;

/** What the main process hears of the page, as foreign data. */
export interface PageLook {
  /** How many characters of text it shows, counted up to a limit. */
  readonly text: number;
  /** Whether a field for a password is shown. */
  readonly password: boolean;
}

const dreyReading = {
  look: (): PageLook => {
    const typed = Typed.of();
    return {
      // Nobody can be sure of the fields of a page this large; short of text it is not.
      text: typed === null ? COUNTED : textBelow(bodyOf(), COUNTED, typed).length,
      password: findIn(document, 'input[type="password" i]').some((field) => isShown(field)),
    };
  },
  html: (): string => shownHtml(bodyOf(), Typed.of(), { links: true }),
  /**
   * The same of a page the owner has open, with the address the text stands at: a link's address can hold a key of his.
   * Nothing where nobody can be sure what he typed.
   */
  own: (): { readonly at: string; readonly html: string } => {
    const typed = Typed.of();
    return { at: location.href, html: typed === null ? '' : shownHtml(bodyOf(), typed, { links: false }) };
  },
};

(globalThis as unknown as { dreyReading: typeof dreyReading }).dreyReading = dreyReading;
