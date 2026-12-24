/**
 * Where an element comes from in the source, as far as a development build says so on the page itself. React, Vue, Svelte
 * and Angular keep it on their own objects, which only the page's own world can see, so this one script runs there: with
 * no more rights than any script of the page, and with nothing of Drey's in it. What it says can be made up by the page.
 *
 * File and line today: Svelte 3 and later, React up to 18, Angular from 17.1 for the component's class. Vue names the
 * file only, React 19 only the component. A production build says nothing. What a tool writes into attributes is read in
 * the isolated world (`source-attributes.ts`).
 */
import { sourceOf, type SourceHint } from './parts/source.js';

declare const DREY_ASK: string;
declare const DREY_ANSWER: string;

document.addEventListener(
  DREY_ASK,
  (event) => {
    let hints: readonly SourceHint[] = [];
    try {
      hints = sourceOf(event.composedPath()[0]);
    } catch {
      // The page's own objects threw: then it says nothing.
    }
    document.dispatchEvent(new CustomEvent(DREY_ANSWER, { detail: JSON.stringify(hints) }));
  },
  { capture: true, once: true },
);
