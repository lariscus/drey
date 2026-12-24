/**
 * A ```mermaid fence in a chat answer, drawn (req-582, board stage2-pia-panel B): a block on the
 * chrome surface inside the transcript, the diagram rendered with the editor's Mermaid configuration and theme in a
 * page of its own where nothing can load (`diagram-frame.ts`), and the editor's `</>` in its
 * corner — *View source* shows the Mermaid text as a code block, a second click the diagram again.
 * A source that does not parse shows its error and the source; so does one that wants an address from the network, by
 * what the page stopped or by what is left in the drawing (`diagram-remote.ts`). Without a renderer (a spec, a
 * host that offers none) the fence stays an ordinary code block. When the app's mode changes a drawing is made anew.
 */
import { onPageMode } from '@markdown-surface/live-preview/page-mode';
import { drawingLoads } from './diagram-remote';
import { el } from './transcript-dom';

/** A diagram drawn, or why not; `remote`: it wanted an address from the network. */
export type DiagramRender = { readonly svg: string } | { readonly error: string } | { readonly remote: true };

export interface DiagramDeps {
  readonly t: (key: 'transcript.diagram_source' | 'transcript.diagram_error' | 'transcript.diagram_remote', params?: Record<string, string>) => string;
  readonly icon?: (name: string, size?: number) => SVGElement;
  /** Renders the Mermaid source; `near` resolves the font the editor uses. */
  readonly render: (source: string, near: HTMLElement) => Promise<DiagramRender>;
}

/** `code`: the code block the source shows as (the transcript's own fence block). */
export function diagramBlock(deps: DiagramDeps, source: string, code: () => HTMLElement): HTMLElement {
  const block = el('div', 'tx-diagram');
  const view = el('div', 'tx-diagram-view');
  const toggle = el('button', 'tx-diagram-source');
  toggle.type = 'button';
  toggle.title = deps.t('transcript.diagram_source');
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-pressed', 'false');
  if (deps.icon !== undefined) {
    toggle.append(deps.icon('code', 16));
  } else {
    toggle.textContent = '</>';
  }
  block.append(view, toggle);

  let drawn: HTMLElement | null = null;
  let showingSource = false;
  const show = (): void => {
    view.replaceChildren(...(showingSource || drawn === null ? [code()] : [drawn]));
    block.classList.toggle('source', showingSource);
    toggle.setAttribute('aria-pressed', String(showingSource));
  };
  toggle.addEventListener('click', () => {
    showingSource = !showingSource;
    show();
  });

  view.classList.add('pending');
  const refuse = (reason: string): void => {
    showingSource = true;
    block.classList.add('failed');
    view.before(el('div', 'tx-diagram-error', reason));
    toggle.hidden = true;
  };
  let turn = 0;
  const draw = (): void => {
    const mine = ++turn;
    void deps.render(source, block).then((result) => {
      if (mine === turn && !toggle.hidden) {
        take(result);
      }
    });
  };
  const take = (result: DiagramRender): void => {
    view.classList.remove('pending');
    if (drawn !== null && !('svg' in result)) {
      return; // drawn once already: the look of before is better than none
    }
    if ('remote' in result || ('svg' in result && drawingLoads(result.svg))) {
      refuse(deps.t('transcript.diagram_remote'));
    } else if ('svg' in result) {
      drawn = el('div', 'tx-diagram-svg');
      // Mermaid's strict mode passes its output through DOMPurify — the editor draws a note's diagrams the same way.
      drawn.innerHTML = result.svg;
    } else {
      refuse(deps.t('transcript.diagram_error', { detail: result.error }));
    }
    show();
  };
  draw();
  onPageMode(block, draw);
  return block;
}
