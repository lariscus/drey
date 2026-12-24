// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderTranscriptMarkdown } from './transcript-markdown';
import type { DiagramRender } from './transcript-diagram';

/** req-582 (board stage2-pia-panel B): a ```mermaid fence in an answer is drawn, with text beside it. */
const t = ((key: string, params?: Record<string, string>) => (params === undefined ? key : `${key} ${JSON.stringify(params)}`)) as never;
const ANSWER = ['Four steps.', '', '```mermaid', 'flowchart LR', '  A --> B', '```', '', 'The split is the open point.'].join('\n');

function draw(result: DiagramRender | null): { node: HTMLElement; seen: string[]; settle: () => Promise<void> } {
  const seen: string[] = [];
  let done: () => void = () => undefined;
  const settled = new Promise<void>((resolve) => (done = resolve));
  const node = renderTranscriptMarkdown(
    {
      highlight: async () => null,
      t,
      ...(result === null
        ? {}
        : {
            diagram: async (source: string) => {
              seen.push(source);
              queueMicrotask(done);
              return result;
            },
          }),
    },
    ANSWER,
  );
  return { node, seen, settle: async () => settled.then(() => new Promise((resolve) => setTimeout(resolve, 0))) };
}

describe('a diagram in an answer (req-582)', () => {
  it('draws the fence through the renderer, between the words before and after it', async () => {
    const { node, seen, settle } = draw({ svg: '<svg viewBox="0 0 10 10"><text>A</text></svg>' });
    await settle();
    expect(seen).toEqual(['flowchart LR\n  A --> B']);
    const kids = [...node.children].map((child) => child.className);
    expect(kids[0]).not.toBe('tx-diagram');
    expect(kids).toContain('tx-diagram');
    expect(node.textContent).toContain('Four steps.');
    expect(node.textContent).toContain('The split is the open point.');
    const block = node.querySelector<HTMLElement>('.tx-diagram')!;
    expect(block.querySelector('.tx-diagram-svg svg')).not.toBeNull();
    expect(block.querySelector('.tx-codeblock')).toBeNull();
  });

  it('shows the Mermaid text on View source, and the diagram again on a second click', async () => {
    const { node, settle } = draw({ svg: '<svg></svg>' });
    await settle();
    const toggle = node.querySelector<HTMLButtonElement>('.tx-diagram-source')!;
    expect(toggle.getAttribute('aria-label')).toBe('transcript.diagram_source');
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(node.querySelector('.tx-diagram .tx-codeblock')?.textContent).toContain('A --> B');
    toggle.click();
    expect(node.querySelector('.tx-diagram .tx-codeblock')).toBeNull();
    expect(node.querySelector('.tx-diagram-svg')).not.toBeNull();
  });

  it('says why a diagram did not draw and shows its source', async () => {
    const { node, settle } = draw({ error: 'Parse error on line 2' });
    await settle();
    expect(node.querySelector('.tx-diagram-error')?.textContent).toBe('transcript.diagram_error {"detail":"Parse error on line 2"}');
    expect(node.querySelector('.tx-diagram .tx-codeblock')?.textContent).toContain('A --> B');
    expect(node.querySelector<HTMLElement>('.tx-diagram-source')?.hidden).toBe(true);
  });

  it('is drawn again when the mode changes, and keeps the drawing it has when that fails', async () => {
    const answers: DiagramRender[] = [{ svg: '<svg data-n="1"></svg>' }, { svg: '<svg data-n="2"></svg>' }, { error: '' }];
    let asked = 0;
    const node = renderTranscriptMarkdown({ highlight: async () => null, t, diagram: async () => answers[asked++] ?? { error: '' } }, ANSWER);
    const turnTo = async (theme: string): Promise<string | undefined> => {
      document.documentElement.dataset['theme'] = theme;
      await new Promise((resolve) => setTimeout(resolve, 0));
      return node.querySelector<SVGElement>('.tx-diagram-svg svg')?.dataset['n'];
    };
    expect(await turnTo('dark')).toBe('1');
    expect(await turnTo('light')).toBe('2');
    expect(await turnTo('dark')).toBe('2');
    expect(asked).toBe(3);
    expect(node.querySelector('.tx-diagram-error')).toBeNull();
  });

  it('stays a code block where the host offers no renderer', () => {
    const { node } = draw(null);
    expect(node.querySelector('.tx-diagram')).toBeNull();
    expect(node.querySelector('.tx-codeblock')?.textContent).toContain('A --> B');
  });
});
