import type { CaptureApi, CaptureLook, CaptureState } from '../../../shared/ipc/quick-capture';
import { TagList } from './tag-list';

declare global {
  interface Window {
    captureApi: CaptureApi;
  }
}

/**
 * The page of the quick capture slip: one field, one place for a clipping, one button that saves. Main holds the text
 * and the clipping and writes the entry; this page shows them and passes on what is typed.
 */
const api = window.captureApi;

const at = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const field = at<HTMLTextAreaElement>('text');
const save = at<HTMLButtonElement>('save');
const clip = at<HTMLButtonElement>('clip');
const picture = at<HTMLImageElement>('picture');
const remove = at<HTMLButtonElement>('remove');
const problem = at('problem');
const tags = new TagList(field, at('tags'));

let saving = false;

function showLook({ mode, palette, accent }: CaptureLook): void {
  const root = document.documentElement;
  root.dataset['theme'] = mode;
  if (palette === null) {
    delete root.dataset['palette'];
  } else {
    root.dataset['palette'] = palette;
  }
  root.style.setProperty('--accent', accent);
}

function name(button: HTMLElement, text: string): void {
  button.title = text;
  button.setAttribute('aria-label', text);
}

function showProblem(text: string | null): void {
  problem.textContent = text ?? '';
  problem.title = text ?? '';
}

function showClipping(source: string | null): void {
  picture.hidden = source === null;
  remove.hidden = source === null;
  clip.hidden = source !== null;
  if (source === null) {
    picture.removeAttribute('src');
  } else {
    picture.src = source;
  }
  allowSave();
}

/** Nothing to save: the button stays in its place, greyed. */
function allowSave(): void {
  save.disabled = saving || (field.value.trim() === '' && !picture.hasAttribute('src'));
}

function show({ text, clipping, canClip, problem: reason, look, texts }: CaptureState): void {
  showLook(look);
  document.title = texts.title;
  at('title').textContent = texts.title;
  field.setAttribute('aria-label', texts.field);
  at('save-label').textContent = texts.save;
  at('save-keys').textContent = texts.saveKeys;
  at('clip-label').textContent = texts.clip;
  at('open-note').textContent = texts.openNote;
  picture.alt = texts.clipping;
  name(remove, texts.removeClipping);
  name(at('close'), texts.close);
  at('tags').setAttribute('aria-label', texts.tags);
  at('place').hidden = !canClip && clipping === null;
  if (field.value !== text) {
    field.value = text;
  }
  field.setSelectionRange(text.length, text.length);
  showProblem(reason);
  showClipping(clipping);
  document.querySelector('main')!.hidden = false;
  field.focus();
  tags.close();
  // Asked for on every opening and not waited for: the slip is there at once.
  void api.tags().then((known) => tags.know(known)).catch(() => undefined);
}

async function saveEntry(): Promise<void> {
  if (save.disabled) {
    return;
  }
  saving = true;
  tags.close();
  field.readOnly = true;
  clip.disabled = remove.disabled = true;
  allowSave();
  const reason = await api.save(field.value).catch((error: unknown) => String(error));
  saving = false;
  field.readOnly = false;
  clip.disabled = remove.disabled = false;
  if (reason === null) {
    field.value = '';
    showClipping(null);
  }
  showProblem(reason);
  allowSave();
  field.focus();
}

async function takeClipping(): Promise<void> {
  clip.disabled = true;
  showProblem(await api.clip().catch((error: unknown) => String(error)));
  clip.disabled = false;
  field.focus();
}

field.addEventListener('input', () => {
  api.keep(field.value);
  allowSave();
});
document.addEventListener('keydown', (event) => {
  if (event.isComposing) {
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    api.close();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void saveEntry();
  }
});
save.addEventListener('click', () => void saveEntry());
clip.addEventListener('click', () => void takeClipping());
remove.addEventListener('click', () => {
  api.removeClipping();
  field.focus();
});
at('open-note').addEventListener('click', () => api.openNote());
at('close').addEventListener('click', () => api.close());

api.onShown(show);
api.onClipping(showClipping);
void api.load().then(show);
