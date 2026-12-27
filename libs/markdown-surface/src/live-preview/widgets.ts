import { WidgetType, type EditorView } from '@codemirror/view';
import { drawTableChanges } from '../changes/table-dom';
import type { TableChanges } from '../changes/table-changes';
import { attachTableCells } from './table-cell-select';
import { applyTableFormulas, tableFormulaMessages } from './table-formula-dom';
import { addWidthButton } from './table-width-view';
import {
  appendTools,
  applyImageSize,
  ignoreWidgetEvent,
  makeEditButton,
  makeLensButton,
} from './widget-chrome';
import { buildCheckBox } from '../../../../shared/markdown/check-box';

// The mermaid diagram widget lives in its own file (it pulls in the lazy
// `import('mermaid')` and its SVG serialisation helper); re-exported here so
// the module's other files keep a single widget import site.
export { MermaidWidget, svgToDataUrl } from './mermaid-widget';

/** A small dot in the item's column, in place of a bullet-list `-` / `*` / `+` marker (req-474); then a ring, then a dash, and from there again. */
export class BulletWidget extends WidgetType {
  constructor(readonly depth = 0) {
    super();
  }

  override eq(other: BulletWidget): boolean {
    return other.depth % 3 === this.depth % 3;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = ['lp-bullet', 'lp-bullet lp-bullet-ring', 'lp-bullet lp-bullet-dash'][this.depth % 3]!;
    return span;
  }
}

/** An ordered item's number (`1.`), at the right of the same column, so its text starts where a bullet's does. */
export class NumberWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: NumberWidget): boolean {
    return other.label === this.label;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-number';
    span.textContent = this.label;
    return span;
  }
}

/**
 * The drawn task checkbox (req-473, `shared/markdown/check-box.ts`) in place
 * of a `[ ]` / `[x]` task marker, in the item's column. The click is
 * handled by the conceal plugin's `mousedown` handler (which edits the
 * underlying text), not by the widget itself -- `ignoreEvent` returning
 * `false` lets the event through to the editor.
 */
export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }

  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-task';
    span.setAttribute('role', 'checkbox');
    span.setAttribute('aria-checked', String(this.checked));
    span.appendChild(buildCheckBox(document, this.checked));
    return span;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

/** A thematic-break line in place of `---` / `***`. */
export class HrWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-hr';
    return span;
  }
}

/**
 * An embedded `<img>` in place of `![alt](path)`. `srcs` holds the ordered
 * servable candidates for the reference (note-relative first, then the
 * vault-root reading — `resolveVaultImageCandidates`); the image walks the
 * list on load errors, and an EMPTY list (unresolvable reference) or a
 * fully failed chain falls back to the placeholder, so a broken reference
 * reads as text instead of a broken icon.
 *
 * `width` / `height` come from an Obsidian-style `![alt|300](path)` /
 * `![alt|300x200](path)` suffix (`shared/image-embed.ts`) and are applied
 * as CSS px; the theme's `max-width: 100%` still caps overflow.
 *
 * `rawUrl` is the reference as written — the placeholder names it, so a
 * broken embed says WHICH target failed (the alt text is irrelevant to
 * loading and a poor diagnostic).
 *
 * When `onOpenImage` is given (and some candidate exists), a hover lens
 * button opens the image in the full-app viewer at whichever
 * candidate ended up loading. Its click is handled by a direct DOM
 * listener that `stopPropagation`s, so CodeMirror never sees it -- no
 * `ignoreEvent` override needed for the lens.
 */
/** Below this rendered size an image embed gets the `lp-image-tiny` box. */
const TINY_IMAGE_PX = 9;

export class ImageWidget extends WidgetType {
  constructor(
    readonly srcs: readonly string[],
    readonly alt: string,
    readonly width: number | null = null,
    readonly height: number | null = null,
    readonly onOpenImage?: (src: string) => void,
    readonly rawUrl = '',
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return (
      other.srcs.join('\0') === this.srcs.join('\0') &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.height === this.height
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-image';
    if (this.srcs.length === 0) {
      span.appendChild(this.placeholder());
      return span;
    }
    // The candidate that ended up loading — the lens opens it, so a
    // root-relative fallback is what the viewer gets.
    let current = this.srcs[0];
    const img = document.createElement('img');
    img.src = current;
    img.alt = this.alt;
    applyImageSize(img, this.width, this.height);
    // A picture of a few pixels (a never-drawn diagram of milestone 64's
    // first build, a tracking dot) would stack the hover buttons on top of
    // each other -- give its embed room for them.
    img.onload = () => {
      span.classList.toggle('lp-image-tiny', img.width < TINY_IMAGE_PX || img.height < TINY_IMAGE_PX);
    };
    img.onerror = () => {
      const next = this.srcs[this.srcs.indexOf(current) + 1];
      if (next !== undefined) {
        current = next;
        img.src = next;
        return;
      }
      img.remove();
      span.querySelector('.lp-tools')?.remove();
      span.querySelector('.lp-resize')?.remove();
      span.appendChild(this.placeholder());
    };
    span.appendChild(img);

    const tools = appendTools(span);
    tools.appendChild(makeEditButton());
    if (this.onOpenImage) {
      const open = this.onOpenImage;
      tools.appendChild(makeLensButton(() => open(current)));
    }

    // Corner grip -- the actual drag is a delegated `EditorView`
    // `pointerdown` handler in `block-render.ts` (the widget has no view).
    const grip = document.createElement('span');
    grip.className = 'lp-resize';
    grip.setAttribute('aria-hidden', 'true');
    span.appendChild(grip);
    return span;
  }

  /**
   * CodeMirror ignores everything inside the widget (default `true`)
   * except a `.lp-resize` grip (the block-render `domEventHandlers` needs
   * that `pointerdown`) and the `</>` "View source" button (its click goes
   * through `clickToReveal`). The lens button handles its own click and
   * `stopPropagation`s, so it never gets here.
   */
  override ignoreEvent(event: Event): boolean {
    if (!(event.target instanceof Element)) {
      return true;
    }
    return (
      event.target.closest('.lp-resize') === null && event.target.closest('.lp-edit') === null
    );
  }

  private placeholder(): HTMLElement {
    const missing = document.createElement('span');
    missing.className = 'lp-image-missing';
    // Name the reference as written -- that is what the user can fix. The
    // alt text says nothing about why an image failed to load.
    const shut = this.srcs.length === 0 && /^https?:/i.test(this.rawUrl);
    missing.textContent = `${shut ? 'picture not loaded, for this chat read text from others' : 'image not found'}: ${this.rawUrl || this.alt || 'image'}`;
    return missing;
  }
}

/**
 * A read-only copy of a rendered image, shown directly below the raw
 * `![alt](path)` line while that image's source is revealed (ADR-0009
 * "Later change"). Unlike `ImageWidget` it has no lens, resize grip or
 * `</>` button -- it is a mirror of what the note will look like, not an
 * interactive surface. It lives in the non-atomic `reveal` decoration
 * layer, so the caret stays on the editable source line above it.
 */
export class ImagePreviewWidget extends WidgetType {
  constructor(
    readonly srcs: readonly string[],
    readonly alt: string,
    readonly width: number | null = null,
    readonly height: number | null = null,
  ) {
    super();
  }

  override eq(other: ImagePreviewWidget): boolean {
    return (
      other.srcs.join(' ') === this.srcs.join(' ') &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.height === this.height
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-image lp-image-preview';
    const img = document.createElement('img');
    // Same candidate walk as `ImageWidget` (note-relative, then vault root).
    let current = this.srcs[0];
    img.src = current;
    img.alt = this.alt;
    applyImageSize(img, this.width, this.height);
    // The raw markup is already on the line above -- a broken reference
    // just drops the mirror instead of showing its own placeholder.
    img.onerror = () => {
      const next = this.srcs[this.srcs.indexOf(current) + 1];
      if (next !== undefined) {
        current = next;
        img.src = next;
        return;
      }
      img.remove();
    };
    span.appendChild(img);
    return span;
  }
}

/**
 * A rendered HTML block (`<div>`, `<table>`, `<details>`, ...) in place of
 * raw HTML in the note -- Markdown allows embedded HTML, so Live Preview
 * renders it. `html` MUST already be sanitized (`sanitize-html.ts`).
 * The hover `</>` reveals the source; content clicks stay in the widget.
 */
export class HtmlBlockWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly source: string,
  ) {
    super();
  }

  override eq(other: HtmlBlockWidget): boolean {
    return other.source === this.source;
  }

  toDOM(): HTMLElement {
    const div = document.createElement('div');
    div.className = 'lp-html';
    div.innerHTML = this.html;
    appendTools(div).appendChild(makeEditButton());
    return div;
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}

/**
 * A rendered HTML table in place of a raw GFM table block. `html` comes from
 * markdown-it with `html: false`, so note content cannot smuggle markup in.
 * The hover `</>` reveals the raw table for editing; the table body itself
 * stays selectable for copying. A cell's formula shows its value, not its
 * source (`applyTableFormulas`, req-597). `changes` draws what the text
 * before had in its place (`changes/table-dom.ts`).
 */
export class TableWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly source: string,
    readonly changes: TableChanges | null = null,
  ) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.source === this.source && other.changes?.key === this.changes?.key;
  }

  toDOM(view: EditorView): HTMLElement {
    const div = document.createElement('div');
    div.className = 'lp-table';
    attachTableCells(div, view);
    div.innerHTML = this.html;
    applyTableFormulas(div, this.source, view.state.facet(tableFormulaMessages));
    if (this.changes !== null) {
      drawTableChanges(div, this.changes);
    }
    const tools = appendTools(div);
    addWidthButton(view, div, tools);
    tools.appendChild(makeEditButton());
    return div;
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}

/**
 * An embedded PDF (`![name](attachments/doc.pdf)`) rendered by
 * Chromium's built-in (PDFium) viewer inside an `<iframe>` --
 * `plugins: true` on the main window is what enables that viewer; no PDF
 * library is bundled (pdf.js would add 2 to 3 MB and a viewer of our own).
 * The frame has no `sandbox` on purpose: the built-in viewer does not run
 * in a sandboxed frame. That is acceptable because its address is always a
 * `drey-asset://` URL this widget built. The reference resolves through the same
 * note-relative-then-vault-root candidate chain as an image
 * (`resolveVaultImageCandidates`).
 *
 * The candidates are HEAD-probed before the frame mounts: an `<iframe>`
 * fires no usable error event when the viewer gets a 404 (it paints its
 * own blank page), so the probe is what makes a broken reference show the
 * compact error box instead. Loading is asynchronous -- a "loading…"
 * note holds the space, mermaid-style.
 *
 * `alt` (the inserted drop keeps the original file name there) is the
 * caption; `rawUrl` is the reference as written and is what the error box
 * names. When `onOpenPdf` is given, a hover lens opens the probed URL as
 * a full PDF tab -- the same recipe as `ImageWidget`'s lens.
 */
export class PdfWidget extends WidgetType {
  constructor(
    readonly srcs: readonly string[],
    readonly alt: string,
    readonly rawUrl = '',
    readonly onOpenPdf?: (src: string) => void,
  ) {
    super();
  }

  override eq(other: PdfWidget): boolean {
    return (
      other.srcs.join(' ') === this.srcs.join(' ') &&
      other.alt === this.alt &&
      other.rawUrl === this.rawUrl
    );
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-pdf';
    const caption = document.createElement('span');
    caption.className = 'lp-pdf-name';
    caption.textContent = this.alt || 'PDF';
    span.appendChild(caption);
    const pending = document.createElement('span');
    pending.className = 'lp-pdf-pending';
    pending.textContent = 'loading PDF…';
    span.appendChild(pending);
    const tools = appendTools(span);
    tools.appendChild(makeEditButton());
    void this.mount(span, tools);
    return span;
  }

  /** HEAD-probe the candidates, then mount the frame (or the error box). */
  private async mount(span: HTMLElement, tools: HTMLElement): Promise<void> {
    let current: string | null = null;
    for (const src of this.srcs) {
      try {
        if ((await fetch(src, { method: 'HEAD' })).ok) {
          current = src;
          break;
        }
      } catch {
        // unreachable / blocked -- try the next candidate
      }
    }
    if (!span.isConnected) {
      return; // the widget was replaced while the probe ran
    }
    span.querySelector('.lp-pdf-pending')?.remove();
    if (!current) {
      const missing = document.createElement('pre');
      missing.className = 'lp-pdf-error';
      // Name the reference as written -- that is what the user can fix.
      missing.textContent = `PDF not found: ${this.rawUrl || this.alt || 'file'}`;
      span.insertBefore(missing, span.querySelector('.lp-tools'));
      return;
    }
    if (this.onOpenPdf) {
      const open = this.onOpenPdf;
      const target = current;
      tools.appendChild(makeLensButton(() => open(target), 'lp-pdf-lens'));
    }
    const frame = document.createElement('iframe');
    frame.className = 'lp-pdf-frame';
    frame.src = current;
    frame.title = this.alt || 'PDF viewer';
    span.insertBefore(frame, span.querySelector('.lp-tools'));
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}

/**
 * A read-only copy of the rendered PDF, shown directly below the raw
 * `![alt](…)` line while that line's source is revealed -- the
 * `ImagePreviewWidget` counterpart (ADR-0009). No probe,
 * no chrome: the raw line above is authoritative, and a dead reference
 * just leaves the viewer's own blank frame.
 */
export class PdfPreviewWidget extends WidgetType {
  constructor(
    readonly srcs: readonly string[],
    readonly alt: string,
  ) {
    super();
  }

  override eq(other: PdfPreviewWidget): boolean {
    return other.srcs.join(' ') === this.srcs.join(' ') && other.alt === this.alt;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'lp-pdf lp-pdf-preview';
    if (this.srcs.length > 0) {
      const frame = document.createElement('iframe');
      frame.className = 'lp-pdf-frame';
      frame.src = this.srcs[0];
      frame.title = this.alt || 'PDF preview';
      span.appendChild(frame);
    }
    return span;
  }
}
