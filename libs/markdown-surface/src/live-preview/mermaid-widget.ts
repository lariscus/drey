import { WidgetType, type EditorView } from '@codemirror/view';
import type { MermaidConfig } from 'mermaid';
import { lazyLibrary } from './lazy-library';
import { onPageMode, pageMode, type PageMode } from './page-mode';
import { addMermaidButtons, type MermaidButton } from './mermaid-buttons';
import { appendTools, ignoreWidgetEvent, makeEditButton, makeLensButton } from './widget-chrome';

/**
 * mermaid is a large renderer (d3, dagre, …) -- load it lazily on the
 * first diagram and configure it once. `securityLevel: 'strict'`
 * routes its output through DOMPurify and blocks click handlers, the
 * safe default for note content.
 */
const loadMermaid = lazyLibrary(async () => (await import('mermaid')).default);

const MERMAID_BASE_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  fontFamily: 'var(--font-sans, system-ui, sans-serif)',
  // Throw a parse error out of `render()` instead of drawing mermaid's
  // built-in "bomb" diagram -- we show our own compact box.
  suppressErrorRendering: true,
};

/** Mermaid's own palette for the mode on screen; the light one is the PDF's too. */
const MERMAID_LOOK: Record<PageMode, MermaidConfig> = {
  dark: { theme: 'dark', darkMode: true },
  light: { theme: 'default', darkMode: false },
};

let mermaidRenderSeq = 0;
let mermaidSetUpAs = '';

/**
 * Before a render, sets mermaid up for the mode on screen and re-pins its
 * `fontFamily` to the editor's *resolved* typeface. `MERMAID_BASE_CONFIG.fontFamily` is `var(--font-sans, …)`, which
 * mermaid resolves against its own offscreen measuring node -- not
 * `.cm-content`, where Settings → Appearance overrides `--font-sans`. So a
 * non-sans editor font makes mermaid measure every label in a fallback sans,
 * size the node box to that, then paint the (wider) real font -- the label
 * spills past its rectangle (mild for serif, ~40% for monospace). Feeding
 * the concrete resolved stack makes measurement and paint agree.
 *
 * `mermaid.initialize` replaces the whole config (it does not merge onto the
 * previous call), so the full config is re-sent when either changed.
 */
function setUpMermaid(mermaid: typeof import('mermaid').default, near: HTMLElement): void {
  const config = mermaidConfigFor(near);
  const as = `${config.theme} ${config.fontFamily}`;
  if (as !== mermaidSetUpAs) {
    mermaidSetUpAs = as;
    mermaid.initialize(config);
  }
}

function editorFont(near: HTMLElement): string {
  const host = near.closest('.cm-scroller') ?? document.querySelector('.cm-scroller');
  return host ? getComputedStyle(host).fontFamily : '';
}

/**
 * The configuration in the mode on screen, with the typeface resolved here: the editor's own, and that of a renderer
 * that draws elsewhere (an answer's diagram).
 */
export function mermaidConfigFor(near: HTMLElement): MermaidConfig {
  const fontFamily = editorFont(near) || getComputedStyle(near).fontFamily || MERMAID_BASE_CONFIG.fontFamily;
  return { ...MERMAID_BASE_CONFIG, ...MERMAID_LOOK[pageMode()], fontFamily };
}

/** A diagram drawn, or why not (the parse error's message). */
export type MermaidRender = { readonly svg: string } | { readonly error: string };

/**
 * Renders one Mermaid source with the editor's configuration (lazy load,
 * `securityLevel: 'strict'`, the resolved font near `near`). Never throws:
 * a parse error comes back as `error`. An answer's diagram is drawn with
 * the same configuration elsewhere ({@link mermaidConfigFor}), so it looks
 * as it does in a note.
 */
export async function renderMermaid(source: string, near: HTMLElement): Promise<MermaidRender> {
  const id = `lp-mermaid-${mermaidRenderSeq++}`;
  try {
    const mermaid = await loadMermaid();
    setUpMermaid(mermaid, near);
    const { svg } = await mermaid.render(id, source);
    return { svg };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  } finally {
    // mermaid can leave its offscreen measuring node behind on a parse error.
    document.getElementById(`d${id}`)?.remove();
  }
}

/**
 * Serialises a rendered SVG string to a `data:` URL an `<img>` (the shared
 * image viewer) can load. A `viewBox` is promoted to explicit `width` /
 * `height` attributes and the `max-width` style dropped, so the `<img>`
 * reports a real `naturalWidth`/`Height` -- mermaid otherwise emits
 * `style="max-width…"` + `width="100%"`, which would give the lightbox a
 * zero natural size and break Fit / zoom.
 */
export function svgToDataUrl(svg: string): string {
  let markup = svg;
  try {
    const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    if (el && el.nodeName.toLowerCase() === 'svg' && !el.querySelector('parsererror')) {
      const vb = el.getAttribute('viewBox');
      const m = vb?.match(/-?[\d.]+\s+-?[\d.]+\s+([\d.]+)\s+([\d.]+)/);
      if (m) {
        el.setAttribute('width', m[1]);
        el.setAttribute('height', m[2]);
        el.style.removeProperty('max-width');
      }
      markup = new XMLSerializer().serializeToString(el);
    }
  } catch {
    // fall back to the raw markup
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/**
 * A rendered Mermaid diagram in place of a ` ```mermaid ` fenced block --
 * Live-Preview-only, like tables: the cursor entering the
 * fence reveals the raw source. Renders asynchronously (dynamic
 * `import('mermaid')`) so the bundle stays out of the initial load; a
 * "rendering…" note holds the space until it resolves, and a parse error
 * becomes a compact inline box rather than throwing into the editor. When
 * the app's mode changes it is drawn again, the old drawing standing until then.
 *
 * With `onZoom` (the Live Preview config's `onZoomDiagram`) a hover lens
 * button opens the diagram in the shared image viewer -- same recipe as
 * `ImageWidget`'s `.lp-lens`, the SVG handed over as a `data:` URL.
 */
export class MermaidWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly onZoom?: (dataUrl: string) => void,
    readonly buttons?: () => readonly MermaidButton[],
  ) {
    super();
  }

  override eq(other: MermaidWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view?: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'lp-mermaid';
    const pending = document.createElement('span');
    pending.className = 'lp-mermaid-pending';
    pending.textContent = 'rendering diagram…';
    wrap.appendChild(pending);
    appendTools(wrap).appendChild(makeEditButton());
    let turn = 0;
    const draw = (): void => {
      const mine = ++turn;
      void renderMermaid(this.source, wrap).then((drawn) => {
        if (mine === turn) {
          this.show(wrap, drawn, view);
        }
      });
    };
    draw();
    onPageMode(wrap, draw);
    return wrap;
  }

  private show(wrap: HTMLElement, drawn: MermaidRender, view: EditorView | undefined): void {
    let result: HTMLElement;
    const renderedSvg = 'svg' in drawn ? drawn.svg : null;
    if ('svg' in drawn) {
      result = document.createElement('div');
      result.className = 'lp-mermaid-svg';
      result.innerHTML = drawn.svg;
    } else {
      result = document.createElement('pre');
      result.className = 'lp-mermaid-error';
      result.textContent = `Mermaid: ${drawn.error}`;
    }
    wrap.querySelectorAll('.lp-mermaid-pending, .lp-mermaid-svg, .lp-mermaid-error, .lp-mermaid-lens').forEach((old) => old.remove());
    // Anchor on `.lp-tools` (a real direct child of `wrap`); `.lp-edit` now
    // lives inside that cluster, so it is no longer a valid `insertBefore`
    // reference node here.
    wrap.insertBefore(result, wrap.querySelector('.lp-tools'));

    if (renderedSvg !== null && this.onZoom) {
      const svg = renderedSvg;
      const zoom = this.onZoom;
      wrap
        .querySelector('.lp-tools')
        ?.appendChild(makeLensButton(() => zoom(svgToDataUrl(svg)), 'lp-mermaid-lens'));
    }
    if (view !== undefined && this.buttons !== undefined) {
      addMermaidButtons(wrap.querySelector('.lp-tools')!, wrap, view, { source: this.source, mistake: 'error' in drawn ? drawn.error : null, buttons: this.buttons });
    }
  }

  override ignoreEvent(event: Event): boolean {
    return ignoreWidgetEvent(event);
  }
}
