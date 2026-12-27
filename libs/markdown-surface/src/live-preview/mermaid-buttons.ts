import type { EditorState } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { fenceLang } from './fenced-code';
import { completeSyntaxTree } from './syntax-tree';

/** The Mermaid block a button stands at, as it is now. */
export interface MermaidPlace {
  readonly source: string;
  /** What Mermaid says is wrong with the text; null while it is drawn or can be. */
  readonly mistake: string | null;
  readonly isEditable: boolean;
  /** The document's text and where the block begins in it. */
  readonly text: string;
  readonly from: number;
  readonly to: number;
  /**
   * Puts `markdown` where the block stands, as one step of the undo history. False when the block is gone or reads
   * otherwise by now.
   */
  replace(markdown: string): boolean;
}

/** A button beside `</>` and the lens of a drawn Mermaid block, from the host. */
export interface MermaidButton {
  readonly title: string;
  icon(): Element;
  /** Why it cannot be used at this block: it stays, greyed, with this as its title. Null: it can. */
  refusal(place: MermaidPlace): string | null;
  run(place: MermaidPlace): void;
}

interface Fence {
  readonly from: number;
  readonly to: number;
}

function mermaidFences(state: EditorState): Fence[] {
  const found: Fence[] = [];
  completeSyntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'FencedCode') {
        return undefined;
      }
      const info = node.node.getChild('CodeInfo');
      if (info !== null && fenceLang(state.sliceDoc(info.from, info.to)) === 'mermaid') {
        found.push({ from: node.from, to: node.to });
      }
      return false;
    },
  });
  return found;
}

/** Where the block written as `block` stands now: at its old place, else at its only one. */
function standsAt(state: EditorState, block: string, from: number): Fence | null {
  const same = mermaidFences(state).filter((fence) => state.sliceDoc(fence.from, fence.to) === block);
  return same.find((fence) => fence.from === from) ?? (same.length === 1 ? same[0]! : null);
}

function placeOf(view: EditorView, wrap: HTMLElement, source: string, mistake: string | null): MermaidPlace | null {
  const at = view.state.doc.lineAt(view.posAtDOM(wrap));
  const fence = mermaidFences(view.state).find(({ from, to }) => from <= at.to && to >= at.from);
  if (fence === undefined) {
    return null;
  }
  const block = view.state.sliceDoc(fence.from, fence.to);
  return {
    source,
    mistake,
    isEditable: !view.state.readOnly && view.state.facet(EditorView.editable),
    text: view.state.doc.toString(),
    from: fence.from,
    to: fence.to,
    replace: (markdown) => {
      const now = view.dom.isConnected ? standsAt(view.state, block, fence.from) : null;
      if (now === null || view.state.readOnly) {
        return false;
      }
      view.dispatch({ changes: { from: now.from, to: now.to, insert: markdown }, annotations: isolateHistory.of('full'), userEvent: 'input.replace' });
      return true;
    },
  };
}

/** The host's buttons in the block's cluster; whether each can be used is asked anew whenever the pointer or the focus comes. */
export function addMermaidButtons(tools: Element, wrap: HTMLElement, view: EditorView, block: { readonly source: string; readonly mistake: string | null; readonly buttons: () => readonly MermaidButton[] }): void {
  const place = (): MermaidPlace | null => placeOf(view, wrap, block.source, block.mistake);
  const draw = (): void => {
    tools.querySelectorAll('.lp-mermaid-action').forEach((old) => old.remove());
    tools.append(...block.buttons().map((button) => elementOf(button, place)));
  };
  draw();
  wrap.onpointerenter = () => tools.querySelectorAll('.lp-mermaid-action').forEach((element) => element.dispatchEvent(new Event('drey-look')));
}

function elementOf(button: MermaidButton, place: () => MermaidPlace | null): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'lp-lens lp-mermaid-action';
  element.append(button.icon());
  const look = (): MermaidPlace | null => {
    const here = place();
    const refusal = here === null ? null : button.refusal(here);
    element.title = refusal ?? button.title;
    element.setAttribute('aria-label', refusal === null ? button.title : `${button.title}: ${refusal}`);
    element.setAttribute('aria-disabled', String(refusal !== null));
    return refusal === null ? here : null;
  };
  // The block is not in the editor yet while it is being built.
  element.title = button.title;
  element.setAttribute('aria-label', button.title);
  queueMicrotask(() => element.isConnected && look());
  element.addEventListener('drey-look', look);
  element.addEventListener('focus', look);
  element.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const here = look();
    if (here !== null) {
      button.run(here);
      look();
    }
  });
  return element;
}
