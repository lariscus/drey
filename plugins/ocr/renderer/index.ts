import type {
  DreyPluginApi,
  EditorContextMenuTarget,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import { followLine, type ClickedLine } from '../shared/ocr-place.js';
import {
  composeInsertedBelow,
  findImageLine,
  imageTargetCandidates,
  rawImageTargetFromLine,
  vaultImageFromUrl,
  type OcrOutcome,
} from '../shared/ocr.js';

/**
 * The ocr plugin's renderer entry: the "Recognize text"
 * context-menu row on images (embedded in a note + the image tab), gated
 * on the ACTIVE provider's `imageAttachments` capability — the row only
 * exists while a vision-capable provider is connected. The transcription
 * itself runs main-side (`backend.invoke('ocr', …)`); this side owns the
 * progress modal (streamed partial text + Cancel, ADR-0014) and routes the
 * result: below the embed through the shared confirmation rewrite,
 * or into a scratch tab for an image tab.
 *
 * Plain DOM, no framework. English everywhere (language convention).
 */

/** Synchronously-readable capability cache for the sync menu callback. */
let vision = false;

/** Where the text goes for an image embedded in a note: the note's tab and the line of the embed as it was clicked. */
interface EmbedTarget {
  /** The clicked tab, exactly (`documents.get` takes it). */
  readonly docPath: string;
  readonly note: { readonly path: string; readonly vaultId: string | null };
  readonly clicked: ClickedLine;
}

/** The clicked image: its vault (null = the active one), its possible paths in order of preference, the insert point. */
interface OcrTarget {
  readonly vaultId: string | null;
  readonly candidates: readonly string[];
  readonly embed: EmbedTarget | null;
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/**
 * The path of the image: the first candidate that exists in its vault. A raw
 * `![…](…)` path may be note-relative (a normal note) or vault-relative (an
 * assistant chat note's attachment line). When none is found the first one
 * wins; the main side then fails visibly if it was wrong.
 */
async function pickImagePath(api: DreyPluginApi, target: OcrTarget): Promise<string> {
  const [first] = target.candidates;
  if (target.candidates.length === 1) {
    return first;
  }
  const files = await api.vault.listFiles(vaultOpts(target.vaultId)).catch(() => []);
  const known = new Set<string>();
  const walk = (entries: typeof files): void => {
    for (const entry of entries) {
      known.add(entry.relativePath);
      walk(entry.children ?? []);
    }
  };
  walk(files);
  return target.candidates.find((candidate) => known.has(candidate)) ?? first;
}

function vaultOpts(vaultId: string | null): { vaultId: string } | undefined {
  return vaultId === null ? undefined : { vaultId };
}

/** Resolves the menu target to an image and its insert point, or null. */
function resolveTarget(api: DreyPluginApi, target: EditorContextMenuTarget): OcrTarget | null {
  if (target.surface === 'image') {
    return { vaultId: target.vaultId ?? null, candidates: [target.imagePath], embed: null };
  }
  // Editor surface: document-scoped only (the entry drawer's and plugin
  // composers' surfaces carry docPath null — no rows there).
  const doc = target.docPath === null ? null : api.documents.get(target.docPath);
  if (target.docPath === null || doc === null) {
    return null;
  }
  // Primary signal: a widget's <img src> reverse-maps exactly, in both
  // editor modes. Fallback: the raw `![…](…)` line under the caret
  // (source mode, or a click on the revealed source container), read in the
  // note's own vault.
  const img = target.target.closest('img');
  const shown = img === null ? null : vaultImageFromUrl(img.getAttribute('src') ?? '');
  const raw = target.lineText === null ? null : rawImageTargetFromLine(target.lineText);
  const candidates = shown !== null ? [shown.path] : raw !== null ? imageTargetCandidates(raw, doc.path) : [];
  if (candidates.length === 0) {
    return null;
  }
  // The click may map to the image but not to a document position (widget
  // DOM outside the view's mapping) — recover by scanning the live buffer
  // for the line referencing that image.
  const lineNumber = target.lineNumber ?? findImageLine(doc.buffer, candidates[0], doc.path);
  if (lineNumber === null) {
    return null;
  }
  return {
    vaultId: shown !== null ? shown.vaultId : doc.vaultId,
    candidates,
    embed: { docPath: target.docPath, note: { path: doc.path, vaultId: doc.vaultId }, clicked: { buffer: doc.buffer, lineNumber } },
  };
}

// -- progress modal ----------------------------------------------------------

interface ModalHandle {
  appendDelta(text: string): void;
  showError(message: string): void;
  close(): void;
}

/** Small modal: streamed partial transcription, elapsed hint, Cancel. `onStop`: Cancel was pressed, or the window is gone. */
function openProgressModal(
  api: DreyPluginApi,
  imagePath: string,
  onStop: () => void,
): ModalHandle {
  const root = document.createElement('div');
  root.style.cssText =
    'display:flex;flex-direction:column;gap:10px;min-width:420px;max-width:560px;' +
    'max-height:60vh;font:var(--fs-text)/1.5 sans-serif;color:inherit;';

  const title = document.createElement('div');
  title.textContent = 'Recognize text';
  title.style.cssText = 'font-weight:600;font-size:var(--fs-title);';
  root.appendChild(title);

  const hint = document.createElement('div');
  hint.textContent = `Transcribing ${baseName(imagePath)} — a local model may take a while.`;
  hint.style.cssText = 'opacity:0.75;';
  root.appendChild(hint);

  const output = document.createElement('pre');
  output.style.cssText =
    'margin:0;padding:10px var(--space-3);overflow:auto;flex:1;min-height:80px;white-space:pre-wrap;' +
    'word-break:break-word;border:1px solid rgba(128,128,128,.35);border-radius:var(--radius-card);' +
    'font:var(--fs-text)/1.5 ui-monospace,monospace;';
  root.appendChild(output);

  const footer = document.createElement('div');
  footer.style.cssText = 'display:flex;align-items:center;gap:10px;';
  const elapsed = document.createElement('span');
  elapsed.textContent = '0 s';
  elapsed.style.cssText = 'opacity:0.75;margin-right:auto;';
  footer.appendChild(elapsed);

  const buttonStyle =
    'cursor:pointer;padding:5px 14px;border-radius:var(--radius-control);' +
    'border:1px solid rgba(128,128,128,.4);background:transparent;color:inherit;font:inherit;';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.textContent = 'Cancel';
  cancelButton.style.cssText = buttonStyle;
  footer.appendChild(cancelButton);

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  closeButton.style.cssText = buttonStyle;
  closeButton.style.display = 'none';
  footer.appendChild(closeButton);
  root.appendChild(footer);

  const startedAt = Date.now();
  const timer = window.setInterval(() => {
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    elapsed.textContent = `${seconds} s`;
  }, 1000);

  // A press beside it does not take it away: it is the only place that shows the run and can stop it.
  const finish = (): void => {
    window.clearInterval(timer);
  };
  const onClose = (): void => {
    finish();
    onStop();
  };
  const close = api.ui.showModal((el) => el.appendChild(root), { keepOpen: true, onClose });

  cancelButton.addEventListener('click', () => {
    onStop();
  });
  closeButton.addEventListener('click', () => close());

  return {
    appendDelta(text) {
      output.textContent += text;
      output.scrollTop = output.scrollHeight;
    },
    showError(message) {
      finish();
      cancelButton.style.display = 'none';
      closeButton.style.display = '';
      const error = document.createElement('div');
      error.textContent = message;
      error.style.cssText = 'color:var(--danger);white-space:pre-wrap;';
      root.insertBefore(error, footer);
    },
    close,
  };
}

// -- the OCR flow ------------------------------------------------------------

async function runOcrFlow(api: DreyPluginApi, target: OcrTarget): Promise<void> {
  const { vaultId, embed } = target;
  const imageVaultPath = await pickImagePath(api, target);
  const taskId = crypto.randomUUID();
  let running = true;
  const modal = openProgressModal(api, imageVaultPath, () => {
    if (running) {
      void api.llm.cancelTask(taskId);
    }
  });

  const unsubscribe = api.backend.on('ocr:delta', (data) => {
    const shape = (data ?? {}) as { taskId?: unknown; text?: unknown };
    if (shape.taskId === taskId && typeof shape.text === 'string') {
      modal.appendDelta(shape.text);
    }
  });

  let outcome: OcrOutcome;
  try {
    outcome = (await api.backend.invoke('ocr', { imageVaultPath, ...vaultOpts(vaultId), taskId })) as OcrOutcome;
  } catch (err) {
    running = false;
    unsubscribe();
    modal.showError(err instanceof Error ? err.message : String(err));
    return; // the modal stays up with the error + Close
  }
  running = false;
  unsubscribe();
  modal.close();

  if (outcome.kind !== 'ok' || outcome.text === '') {
    return; // cancelled (or an empty transcription) — quiet close
  }
  const image = baseName(imageVaultPath);
  if (embed === null) {
    openInNewTab(api, image, outcome.text);
    if (outcome.cut === true) {
      api.ui.toast({ text: api.i18n.t('ocr.cut', { image }), kind: 'error' });
    }
    return;
  }
  await insertBelow(api, embed, { path: imageVaultPath, text: outcome.text, cut: outcome.cut === true });
}

/**
 * An unsaved scratch tab next to the image's name (the tags plugin's search-export pattern). The image extension stays
 * in the name so a real note never collides.
 */
function openInNewTab(api: DreyPluginApi, image: string, text: string): void {
  api.documents.openScratch(`${image}.md`, text);
}

async function insertBelow(api: DreyPluginApi, embed: EmbedTarget, read: { readonly path: string; readonly text: string; readonly cut: boolean }): Promise<void> {
  const image = baseName(read.path);
  // Embedded image: splice below the embed line through the shared
  // confirmation dialog; the host's applyRewrite saves on
  // confirm. Live buffer first — the disk copy may be staler.
  const doc = api.documents.get(embed.docPath);
  let before = doc?.buffer ?? null;
  if (before === null) {
    before = await api.vault.readFile(embed.note.path, vaultOpts(embed.note.vaultId)).then((file) => file.content, () => null);
  }
  // The note, or the picture in it, may be gone since the click; the text is kept all the same.
  const line = before === null ? null : followLine(embed.clicked, before.replaceAll('\r\n', '\n'), { path: read.path, docPath: embed.note.path });
  if (before === null || line === null) {
    openInNewTab(api, image, read.text);
    const gone = api.i18n.t('ocr.place_gone', { image });
    api.ui.toast({ text: read.cut ? `${gone} ${api.i18n.t('ocr.cut', { image })}` : gone, kind: 'error' });
    return;
  }
  const outcome = await api.documents.requestRewrite({
    path: embed.docPath,
    before,
    after: composeInsertedBelow(before, line, read.text),
    title: 'Recognize text',
    summary: api.i18n.t(read.cut ? 'ocr.summary_cut' : 'ocr.summary', { image }),
    previewStyle: 'localized',
  });
  if (outcome === 'not-written') {
    openInNewTab(api, image, read.text);
    api.ui.toast({ text: api.i18n.t('ocr.note_not_open', { image }), kind: 'error' });
  }
}

// -- activation --------------------------------------------------------------

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // Seed the capability cache, then keep it fresh via the config-write
    // push — a provider switch flips the row without an app restart.
    void api.llm
      .capabilities()
      .then((caps) => {
        vision = caps.imageAttachments;
      })
      .catch(() => {
        vision = false; // unrouted provider id — no rows until it is fixed
      });
    api.llm.onCapabilitiesChanged((caps) => {
      vision = caps.imageAttachments;
    });

    api.editor.registerContextMenuItems((target) => {
      const resolved = resolveTarget(api, target);
      if (resolved === null) {
        return []; // not an image — no row (an absent plugin contributes nothing either way)
      }
      // The row shows on every resolvable image: ENABLED when the active
      // provider can actually read images, GRAYED when the LLM switch is
      // off or the provider lacks the imageAttachments capability — so the
      // feature stays discoverable and the missing prerequisite is visible.
      const ready = api.llm.enabled() && vision;
      return [
        {
          label: 'Recognize text',
          ...(ready ? {} : { disabled: true as const }),
          run: () => {
            if (ready) {
              void runOcrFlow(api, resolved);
            }
          },
        },
      ];
    });
  },
};

export default plugin;
