import { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { imageExtension, pdfExtension } from '../../../shared/asset-name';
import { externalDocumentExtension, localFileHref } from '../../../shared/external-document';
import { markdownLinkText } from '../../../shared/link-scan';
import { DropLink, markdownLink, parseVaultDrop, VAULT_PATHS_DT_TYPE, vaultFileLink } from './drop-links';

/**
 * Paste / drop into the editor. One
 * CodeMirror extension, mounted on every surface that sets
 * `imageCapture` -- the full-page editor and the "Add entry" drawer.
 * Handles:
 *
 * - an **image file** (paste, OS drag) -> bytes saved into the vault's
 *   per-note `attachments/`, `![](attachments/…)` inserted;
 * - a **PDF file** (paste, OS drag) -> staged name-preserving
 *   into `attachments/`, `![name](attachments/…)` inserted -- the embed
 *   renders as an inline PDF viewer (Live Preview) and Ctrl-click / the
 *   Files panel open it as a PDF tab;
 * - **vault files** dragged from the Files panel
 *   (`application/x-drey-vault-path`, a multi-selection on
 *   `application/x-drey-vault-paths`) -> always a link, never the contents
 *   (req-598, `drop-links.ts`): a note a wikilink, an image or PDF an embed
 *   in place (no copy), any other file a Markdown link; one link per file;
 *   a file of another vault is refused;
 * - an **Office document** from the OS (ADR-0066): a plain drop stages it
 *   into `attachments/` like any other leftover file; an `Alt`-drop
 *   copies nothing and links the file where it lives (`file:` link);
 * - any other **OS file**, text files included, is staged into
 *   `attachments/` and linked -- a drop never inserts a file's contents;
 * - a **web image** dragged from a browser -> downloaded via `saveFromUrl`
 *   and inserted with a visible `[Source](<url>)` line beneath it.
 *
 * A save that has to await shows a `![](uploading:<id>)` placeholder that
 * is swapped for the real link (or rolled back on failure) by a plain
 * text match.
 */
export interface ImagePasteConfig {
  /** Persists raw bytes; resolves to the path from the note's own folder. Rejects with a user message. */
  save: (bytes: Uint8Array, ext: string) => Promise<string>;
  /**
   * Name-preserving variant for PDFs: stores the bytes under a
   * sanitized form of `fileName` in the note's `attachments/`; resolves to
   * the note-relative path for the embed. Rejects with a user message.
   */
  saveNamed?: (bytes: Uint8Array, fileName: string) => Promise<string>;
  /** The open document's vault-relative path, for the link to a file dragged from the Files panel. */
  notePath?: () => string | null;
  /** The open document's vault id: a Files-panel drop from another vault is refused. */
  noteVaultId?: () => string | null;
  /** The link the editor writes to a vault note (what the `[[` completion inserts). */
  noteLink?: (vaultPath: string, vaultId: string | undefined) => string;
  /** Shown when a Files-panel drop comes from another vault than the open document's. */
  crossVaultMessage?: string;
  /** Downloads a web image into the vault; resolves to the path from the note's own folder. */
  saveFromUrl?: (url: string) => Promise<string>;
  /**
   * The absolute path of a dropped OS file, `''` when it has none. Enables
   * the `Alt`-drop that links a document where it lives instead of
   * copying it into `attachments/` (ADR-0066).
   */
  pathForFile?: (file: File) => string;
  /** The view left the note while the file was saved: exchanges `placeholder` for the link in the note's own text. */
  settleLeft?: (placeholder: string, link: string) => void;
  /** Shown to the user when a save / read fails, or a file is too large. */
  onError?: (message: string) => void;
}

/** The DataTransfer type the Files panel sets on `dragstart`. */
export const VAULT_PATH_DT_TYPE = 'application/x-drey-vault-path';

/** A leftover OS file bigger than this is refused, not staged (attachments bloat). */
export const ATTACH_DROP_MAX = 100 * 1024 * 1024;

/**
 * True for a dropped/pasted file that is an image -- by MIME (the fast
 * path) or, when the OS left `type` blank (common for a Windows Explorer
 * drag), by a recognised image extension on the name.
 */
function isImageFile(type: string, name: string | undefined): boolean {
  return type.startsWith('image/') || !!imageExtension(name ?? '');
}

/** Image files carried by a clipboard or drag `DataTransfer`. */
function imageFiles(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') {
      continue;
    }
    const file = item.getAsFile();
    if (file && isImageFile(item.type, file.name)) {
      out.push(file);
    }
  }
  // Some drops expose `files` but not `items`.
  if (out.length === 0) {
    for (const file of Array.from(data.files ?? [])) {
      if (isImageFile(file.type, file.name)) {
        out.push(file);
      }
    }
  }
  return out;
}

/** Session-unique placeholder id -- no crypto needed, just find/replace-safe. */
let placeholderSeq = 0;

/**
 * True for a dropped/pasted file that is a PDF -- by MIME (the fast path)
 * or, when the OS left `type` blank (common for a Windows Explorer drag),
 * by a `.pdf` extension on the name.
 */
function isPdfFile(type: string, name: string | undefined): boolean {
  return !!pdfExtension(type || (name ?? ''));
}

/** PDF files carried by a clipboard or drag `DataTransfer`. */
function pdfFiles(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') {
      continue;
    }
    const file = item.getAsFile();
    if (file && isPdfFile(item.type, file.name)) {
      out.push(file);
    }
  }
  // Some drops expose `files` but not `items`.
  if (out.length === 0) {
    for (const file of Array.from(data.files ?? [])) {
      if (isPdfFile(file.type, file.name)) {
        out.push(file);
      }
    }
  }
  return out;
}

/**
 * The change + resulting caret for inserting `text` on its own line at
 * `at` -- a leading newline unless already at line start, a trailing one
 * always, caret parked on the line after. Keeps a rendered image from
 * fusing to a heading and stops Live Preview revealing the raw link the
 * caret would otherwise touch.
 */
function ownLineInsert(
  view: EditorView,
  at: number,
  text: string,
): { from: number; insert: string; anchor: number } {
  const atLineStart = view.state.doc.lineAt(at).from === at;
  const insert = `${atLineStart ? '' : '\n'}${text}\n`;
  return { from: at, insert, anchor: at + insert.length };
}

/**
 * Inserts a `![](uploading:<id>)` placeholder on its own line at the
 * caret and returns the token + whether a leading newline was added
 * (needed to roll the whole thing back on failure). Synchronous.
 */
function insertPlaceholder(view: EditorView): { token: string; atLineStart: boolean } {
  const token = `![](uploading:${Date.now().toString(36)}-${(placeholderSeq++).toString(36)})`;
  const at = view.state.selection.main.from;
  const atLineStart = view.state.doc.lineAt(at).from === at;
  const { from, insert, anchor } = ownLineInsert(view, at, token);
  view.dispatch({ changes: { from, insert }, selection: { anchor } });
  return { token, atLineStart };
}

/** Swaps a placeholder for `replacement`, or rolls it (and its newlines) back out. */
function settlePlaceholder(
  view: EditorView,
  handle: { token: string; atLineStart: boolean },
  replacement: string,
  config: ImagePasteConfig,
): void {
  const idx = view.state.doc.toString().indexOf(handle.token);
  if (idx === -1) {
    config.settleLeft?.(handle.token, replacement); // deleted by the user, or in a note this view shows no more
    return;
  }
  if (replacement === '') {
    const from = Math.max(0, idx - (handle.atLineStart ? 0 : 1));
    const to = Math.min(idx + handle.token.length + 1, view.state.doc.length);
    view.dispatch({ changes: { from, to, insert: '' } });
  } else {
    view.dispatch({ changes: { from: idx, to: idx + handle.token.length, insert: replacement } });
  }
}

/** Placeholder -> `await produce()` -> settle; `onError` + rollback on rejection. */
async function resolveInserted(
  view: EditorView,
  produce: () => Promise<string>,
  config: ImagePasteConfig,
): Promise<void> {
  const handle = insertPlaceholder(view);
  let replacement: string;
  try {
    replacement = await produce();
  } catch (error) {
    config.onError?.(error instanceof Error ? error.message : String(error));
    replacement = '';
  }
  settlePlaceholder(view, handle, replacement, config);
}

/** An image file (paste / OS drag): save the bytes, insert `![](attachments/…)`. */
async function insertImage(view: EditorView, file: File, config: ImagePasteConfig): Promise<void> {
  const ext = imageExtension(file.type || file.name || '');
  if (!ext) {
    return;
  }
  await resolveInserted(
    view,
    async () => markdownLink('', await config.save(new Uint8Array(await file.arrayBuffer()), ext), true),
    config,
  );
}

/**
 * Image files picked through the formatting toolbar's image button: the
 * same save-and-insert path a pasted image takes, one after another.
 */
export async function insertImageFiles(
  view: EditorView,
  files: readonly File[],
  config: ImagePasteConfig,
): Promise<void> {
  for (const file of files) {
    await insertImage(view, file, config);
  }
}

/**
 * A PDF file (paste / OS drag): staged name-preserving into the
 * note's `attachments/`, inserted as `![name](attachments/…)`. The
 * original name is the alt text -- it becomes the embed's caption and
 * stays the readable label in raw mode.
 */
async function insertPdf(view: EditorView, file: File, config: ImagePasteConfig): Promise<void> {
  const saveNamed = config.saveNamed;
  if (!saveNamed) {
    return;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  await resolveInserted(
    view,
    async () => markdownLink(file.name, await saveNamed(bytes, file.name), true),
    config,
  );
}

/**
 * A leftover OS file (nothing earlier in the cascade claimed it — not an
 * image, PDF or vault-panel drag): staged
 * name-preserving into the note's `attachments/` and inserted as a plain
 * Markdown LINK at the drop point. Milestone 31 — this drop used to be
 * swallowed silently.
 */
async function insertAttachedFile(
  view: EditorView,
  file: File,
  config: ImagePasteConfig,
): Promise<void> {
  const saveNamed = config.saveNamed;
  const dot = file.name.lastIndexOf('.');
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  if (!saveNamed || ext === '') {
    config.onError?.(`Skipped "${file.name}" — a file without an extension can't be attached.`);
    return;
  }
  await resolveInserted(view, async () => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return markdownLink(file.name, await saveNamed(bytes, file.name), false);
  }, config);
}

/** Every file a paste or drop carries; some expose only `items`. */
function carriedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? []);
  if (files.length) {
    return files;
  }
  return Array.from(data?.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}

/** Each file by its own kind: an image, a PDF, or anything else, staged and linked. */
function insertFiles(view: EditorView, files: readonly File[], config: ImagePasteConfig): void {
  for (const file of files) {
    if (isImageFile(file.type, file.name)) {
      void insertImage(view, file, config);
    } else if (isPdfFile(file.type, file.name)) {
      void insertPdf(view, file, config);
    } else if (file.size > ATTACH_DROP_MAX) {
      config.onError?.(`"${file.name}" is too large to attach (over 100 MB).`);
    } else {
      void insertAttachedFile(view, file, config);
    }
  }
}

/** Inserts `text` inline at the caret and parks the caret behind it. */
function insertInline(view: EditorView, text: string): void {
  const at = view.state.selection.main.from;
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
}

/**
 * The documents of an `Alt`-drop that can be linked where they live
 * (ADR-0066): files on the document allowlist with a local absolute path.
 * Empty when the drop carries anything else -- the normal cascade then
 * handles all of it.
 */
function linkableDocuments(
  data: DataTransfer | null,
  config: ImagePasteConfig,
): { name: string; href: string }[] {
  const pathFor = config.pathForFile;
  const files = Array.from(data?.files ?? []);
  if (!pathFor || files.length === 0) {
    return [];
  }
  const out: { name: string; href: string }[] = [];
  for (const file of files) {
    const href = externalDocumentExtension(file.name) ? localFileHref(pathFor(file)) : null;
    if (href === null) {
      return [];
    }
    out.push({ name: file.name, href });
  }
  return out;
}

/**
 * Vault files dragged from the Files panel (req-598): one link each, no
 * copy, never the contents. A single non-embed link goes inline at the
 * drop point; an embed, or several links, one per line.
 */
function insertVaultLinks(view: EditorView, links: readonly DropLink[]): void {
  if (links.length === 0) {
    return;
  }
  if (links.length === 1 && !links[0].embed) {
    insertInline(view, links[0].text);
    return;
  }
  const at = view.state.selection.main.from;
  const { from, insert, anchor } = ownLineInsert(view, at, links.map((l) => l.text).join('\n'));
  view.dispatch({ changes: { from, insert }, selection: { anchor } });
}

/** The vault files a Files-panel drag carries (the multi-selection type first). */
function vaultDropEntries(data: DataTransfer | null): ReturnType<typeof parseVaultDrop> {
  const many = data?.getData(VAULT_PATHS_DT_TYPE) ?? '';
  return parseVaultDrop(many || (data?.getData(VAULT_PATH_DT_TYPE) ?? ''));
}

/**
 * The image URL a browser drag carries: the first real entry of
 * `text/uri-list`, else an `<img src>` in `text/html`, else `text/plain`.
 * Returns `''` unless it is an `http(s)` URL that is plausibly an image
 * (an `<img>` was in the html, or the path has an image extension) -- so a
 * plain dragged hyperlink is left alone, not downloaded.
 */
function imageUrlFromTransfer(data: DataTransfer | null): string {
  if (!data) {
    return '';
  }
  const html = data.getData('text/html');
  const fromList =
    data
      .getData('text/uri-list')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#')) ?? '';
  let url = fromList;
  if (!url && html) {
    url =
      new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src')
        ?.trim() ?? '';
  }
  if (!url) {
    url = data.getData('text/plain').trim();
  }
  if (!/^https?:\/\//i.test(url)) {
    return '';
  }
  let looksImage = /<img\b/i.test(html);
  if (!looksImage) {
    try {
      looksImage = !!imageExtension(new URL(url).pathname);
    } catch {
      return '';
    }
  }
  return looksImage ? url : '';
}

/** A web image dragged from a browser: download it, insert `![](…)` + a `[Source](<url>)` line. */
async function insertFromUrl(
  view: EditorView,
  url: string,
  config: ImagePasteConfig,
): Promise<void> {
  await resolveInserted(
    view,
    async () => `${markdownLink('', await config.saveFromUrl!(url), true)}\n[Source](<${url}>)`,
    config,
  );
}

export function imagePaste(config: ImagePasteConfig): Extension {
  const wantsDrop = (data: DataTransfer | null): boolean => {
    const types = Array.from(data?.types ?? []);
    return ['Files', VAULT_PATH_DT_TYPE, VAULT_PATHS_DT_TYPE, 'text/uri-list', 'text/html'].some((t) =>
      types.includes(t),
    );
  };

  return EditorView.domEventHandlers({
    dragover(event, view) {
      if (!view.state.readOnly && wantsDrop(event.dataTransfer)) {
        event.preventDefault(); // required for `drop` to fire
      }
      return false;
    },
    drop(event, view) {
      if (view.state.readOnly) {
        return false;
      }
      const data = event.dataTransfer;

      // `Alt`-drop of Office documents (ADR-0066): nothing is copied, each
      // is linked where it lives. A plain drop falls through to the
      // leftovers branch below and is staged into attachments/.
      const linked = event.altKey ? linkableDocuments(data, config) : [];
      if (linked.length) {
        event.preventDefault();
        const dropAt =
          view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
          view.state.selection.main.from;
        view.dispatch({ selection: { anchor: dropAt } });
        insertInline(view, linked.map((doc) => markdownLinkText(doc.name, doc.href)).join(' '));
        return true;
      }

      const files = carriedFiles(data);
      const vaultDrop = files.length ? [] : vaultDropEntries(data);
      const url = files.length || vaultDrop.length || !config.saveFromUrl ? '' : imageUrlFromTransfer(data);
      if (!files.length && !vaultDrop.length && !url) {
        return false; // a plain text / URL drag we won't act on -- let CodeMirror handle it
      }
      event.preventDefault();

      const at =
        view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.from;
      view.dispatch({ selection: { anchor: at } });

      if (files.length) {
        insertFiles(view, files, config);
      } else if (vaultDrop.length) {
        // A link per file, never the contents (req-598). A link resolves
        // against the open note's vault, so a file of another vault would
        // point at nothing (or at an unrelated file): refused, not written.
        const noteVault = config.noteVaultId?.() ?? null;
        const foreign = vaultDrop.some((e) => e.vaultId && noteVault && e.vaultId !== noteVault);
        if (foreign) {
          config.onError?.(config.crossVaultMessage ?? 'Only files of this folder can be linked.');
        } else {
          const notePath = config.notePath?.() ?? '';
          const noteLink = config.noteLink;
          insertVaultLinks(
            view,
            vaultDrop.map((e) =>
              vaultFileLink(e.path, notePath, noteLink ? (p) => noteLink(p, e.vaultId) : undefined),
            ),
          );
        }
      } else {
        void insertFromUrl(view, url, config);
      }
      return true;
    },
    paste(event, view) {
      if (view.state.readOnly) {
        return false;
      }
      // A clipboard without a picture or PDF is left to the text paste.
      if (!imageFiles(event.clipboardData).length && !pdfFiles(event.clipboardData).length) {
        return false;
      }
      event.preventDefault();
      insertFiles(view, carriedFiles(event.clipboardData), config);
      return true;
    },
  });
}
