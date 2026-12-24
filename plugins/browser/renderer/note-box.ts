/**
 * The note about a picked element. The page itself is painted above everything the window draws, so it steps aside while
 * the note is open: what stands under the note is a picture of the page as it was at the click, and nothing moves.
 */
import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { OpenNote, PointingStore } from './pointing.js';

/** Between the element, the box and the edge of the page. */
const GAP = 8;

export interface NoteBox {
  render(): void;
  /** To his words, when something waits for them. */
  focus(): void;
  /** The page's area changed its size. */
  place(): void;
  dispose(): void;
}

/** What the owner reads of the element: its tag and name. It is text of the page, so it is only ever set as text. */
const nameOf = ({ picked }: OpenNote): string => [picked.element.tag, picked.element.name || picked.element.text].filter((part) => part !== '').join(' · ');

export function createNoteBox(viewport: HTMLElement, tabId: string, store: PointingStore, i18n: Pick<PluginI18nApi, 't'>): NoteBox {
  let shown: { readonly note: OpenNote; readonly root: HTMLElement; readonly url: string | null; update(): void; place(): void; focus(): void } | null = null;

  const clear = (): void => {
    shown?.root.remove();
    if (shown !== null && shown.url !== null) {
      URL.revokeObjectURL(shown.url);
    }
    shown = null;
  };

  const open = (note: OpenNote): void => {
    const root = document.createElement('div');
    root.className = 'drey-browser-picked';
    const { still } = note.picked;
    const url = still === null ? null : URL.createObjectURL(new Blob([still.slice()], { type: 'image/png' }));
    if (url !== null) {
      const page = document.createElement('img');
      page.className = 'drey-browser-still';
      page.alt = '';
      page.src = url;
      root.append(page);
    }
    const form = noteForm(tabId, store, i18n, nameOf(note));
    root.append(form.element);
    viewport.append(root);
    const place = (): void => {
      placeStill(root);
      placeBeside(form.element, note.picked.element, root);
    };
    shown = { note, root, url, update: form.update, place, focus: form.focus };
    form.update();
    place();
    form.focus();
  };

  return {
    render(): void {
      const note = store.note(tabId);
      if (note === null || note.picked !== shown?.note.picked) {
        clear();
      }
      if (note !== null && shown === null) {
        open(note);
      } else {
        shown?.update();
        shown?.place();
      }
    },
    focus: () => shown?.focus(),
    place: () => shown?.place(),
    dispose: clear,
  };
}

/** The page lies on whole pixels (`setBounds`), its area in the window may not: the picture goes where the page was. */
function placeStill(area: HTMLElement): void {
  const page = area.querySelector<HTMLElement>('.drey-browser-still');
  const { left, top, width } = area.getBoundingClientRect();
  page?.style.setProperty('left', `${Math.round(left) - left}px`);
  page?.style.setProperty('top', `${Math.round(top) - top}px`);
  page?.style.setProperty('width', `${Math.round(width)}px`);
}

/** Under the element, else above it, else at the lower edge; always whole inside the page's area. */
function placeBeside(box: HTMLElement, { box: element, viewport }: OpenNote['picked']['element'], area: HTMLElement): void {
  const scale = viewport.width > 0 ? area.clientWidth / viewport.width : 1;
  const within = (at: number, size: number, room: number): number => Math.max(GAP, Math.min(at, room - size - GAP));
  const under = (element.y + element.height) * scale + GAP;
  const above = element.y * scale - GAP - box.offsetHeight;
  const top = under + box.offsetHeight + GAP <= area.clientHeight || above < GAP ? under : above;
  box.style.left = `${within(element.x * scale, box.offsetWidth, area.clientWidth)}px`;
  box.style.top = `${within(top, box.offsetHeight, area.clientHeight)}px`;
}

function noteForm(tabId: string, store: PointingStore, i18n: Pick<PluginI18nApi, 't'>, element: string): { readonly element: HTMLElement; update(): void; focus(): void } {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className });
  const button = (rank: 'primary' | 'quiet', label: string): HTMLButtonElement => Object.assign(make('button', `btn ${rank}`), { type: 'button', textContent: label });

  const box = make('div', 'drey-browser-note');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', i18n.t('browser.note', { element }));
  const about = make('div', 'drey-browser-note-about');
  about.textContent = element;
  about.title = element;
  const words = make('textarea', 'drey-browser-note-words');
  words.rows = 3;
  words.placeholder = i18n.t('browser.note.words');
  words.setAttribute('aria-label', words.placeholder);
  const pictureless = make('p', 'drey-browser-note-pictureless');
  pictureless.textContent = i18n.t('browser.note.no_picture');
  const failure = make('p', 'drey-browser-note-failure status-error');
  failure.setAttribute('role', 'alert');

  const foot = make('div', 'drey-browser-note-foot');
  const toLabel = make('label', 'drey-browser-note-to');
  const to = make('select', 'drey-browser-note-receiver');
  toLabel.append(i18n.t('browser.note.to'), to);
  const cancel = button('quiet', i18n.t('browser.note.cancel'));
  const send = button('primary', i18n.t('browser.note.send'));
  foot.append(toLabel, cancel, send);
  box.append(about, words, pictureless, failure, foot);

  words.addEventListener('input', () => store.write(tabId, words.value));
  to.addEventListener('change', () => store.sendTo(tabId, to.value));
  cancel.addEventListener('click', () => store.cancel(tabId));
  send.addEventListener('click', () => void store.send(tabId));
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      store.cancel(tabId);
    } else if (event.key === 'Enter' && event.target === words && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void store.send(tabId);
    }
  });

  const update = (): void => {
    const note = store.note(tabId);
    if (note === null) {
      return;
    }
    const receivers = store.receivers();
    if (words.value !== note.words) {
      words.value = note.words;
    }
    words.readOnly = note.sending;
    pictureless.hidden = note.picked.picture !== null;
    to.replaceChildren(...receivers.map(({ id, label }) => new Option(label, id)));
    to.value = store.receiverOf(tabId)?.id ?? '';
    to.disabled = note.sending || receivers.length < 2;
    failure.textContent = note.failure;
    failure.hidden = note.failure === '';
    cancel.disabled = note.sending;
    cancel.title = note.sending ? i18n.t('browser.note.sending') : '';
    send.disabled = note.sending || receivers.length === 0 || note.words.trim() === '';
    send.title = receivers.length === 0 ? i18n.t('browser.note.nobody') : note.words.trim() === '' ? i18n.t('browser.note.no_words') : '';
  };
  return { element: box, update, focus: () => words.focus() };
}
