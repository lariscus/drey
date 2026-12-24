import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { extendedMarkdown } from '../markdown-extensions';
import { blockDecorations, LivePreviewConfig } from './block-render';
import { isPlantUmlLang } from './fenced-code';
import { PlantUmlOutcome, PlantUmlSurface, PlantUmlWidget } from './plantuml-widget';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20"/></svg>';
const FENCE = '```plantuml\nAlice -> Bob: hi\n```';

/** A surface whose renders the test answers by hand. */
function fakeSurface(): { surface: PlantUmlSurface; answer: (o: PlantUmlOutcome) => void; cancelled: () => number; sources: string[] } {
  let answer: (o: PlantUmlOutcome) => void = () => undefined;
  let cancelled = 0;
  const sources: string[] = [];
  const surface: PlantUmlSurface = {
    render: (source) => {
      sources.push(source);
      return {
        outcome: new Promise<PlantUmlOutcome>((resolve) => (answer = resolve)),
        cancel: () => {
          cancelled++;
          answer({ cancelled: true });
        },
      };
    },
    messages: {
      rendering: 'Rendering diagram…',
      needsRenderer: 'PlantUML needs Java and plantuml.jar',
      failed: (message) => `PlantUML: ${message}`,
      stop: 'Stop rendering',
    },
  };
  return { surface, answer: (o) => answer(o), cancelled: () => cancelled, sources };
}

function state(doc: string, anchor = 0): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor },
    extensions: [markdown({ base: markdownLanguage, extensions: [{ remove: ['Emoji'] }, ...extendedMarkdown] })],
  });
}

function widgetsOf(config: LivePreviewConfig, doc: string, anchor = 0): unknown[] {
  const out: unknown[] = [];
  blockDecorations(state(doc, anchor), config).between(0, doc.length, (_f, _t, deco) => {
    out.push(deco.spec['widget']);
  });
  return out;
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('PlantUML fences in Live Preview (req-654c)', () => {
  it('knows the two fence languages', () => {
    expect(isPlantUmlLang('plantuml')).toBe(true);
    expect(isPlantUmlLang('puml')).toBe(true);
    expect(isPlantUmlLang('mermaid')).toBe(false);
  });

  it('renders ```plantuml and ```puml as a PlantUmlWidget when the host has a renderer', () => {
    const { surface } = fakeSurface();
    const config: LivePreviewConfig = { resolveImage: (u) => [u], plantUml: surface };
    const [widget] = widgetsOf(config, `intro\n\n${FENCE}\n\nend`);
    expect(widget).toBeInstanceOf(PlantUmlWidget);
    expect((widget as PlantUmlWidget).source).toBe('Alice -> Bob: hi');
    expect(widgetsOf(config, 'x\n\n```puml\nA -> B\n```\n')).toHaveLength(1);
  });

  it('leaves the fence as code without a renderer, and reveals it while the caret is inside', () => {
    expect(widgetsOf({ resolveImage: (u) => [u] }, `intro\n\n${FENCE}\n`)).toHaveLength(0);
    const { surface } = fakeSurface();
    const doc = `intro\n\n${FENCE}\n`;
    expect(widgetsOf({ resolveImage: (u) => [u], plantUml: surface }, doc, doc.indexOf('Alice'))).toHaveLength(0);
  });
});

describe('PlantUmlWidget (req-654c)', () => {
  it('shows "rendering" with a stop button, then the diagram as an image with a lens', async () => {
    const fake = fakeSurface();
    const zoomed: string[] = [];
    const widget = new PlantUmlWidget('A -> B', fake.surface, (url) => zoomed.push(url));
    const dom = widget.toDOM();
    document.body.appendChild(dom);
    expect(dom.querySelector('.lp-mermaid-pending')?.textContent).toBe('Rendering diagram…');
    expect(dom.querySelector('.lp-stop')?.getAttribute('aria-label')).toBe('Stop rendering');
    fake.answer({ svg: SVG });
    await flush();
    const img = dom.querySelector<HTMLImageElement>('img.lp-plantuml-img');
    expect(img?.src.startsWith('data:image/svg+xml')).toBe(true);
    expect(dom.querySelector('.lp-mermaid-pending')).toBeNull();
    expect(dom.querySelector('.lp-stop')).toBeNull();
    dom.querySelector<HTMLButtonElement>('.lp-lens')!.click();
    expect(zoomed).toHaveLength(1);
    dom.remove();
  });

  it('without a renderer shows the source with the quiet line', async () => {
    const fake = fakeSurface();
    const dom = new PlantUmlWidget('A -> B', fake.surface).toDOM();
    fake.answer({ unavailable: true });
    await flush();
    expect(dom.querySelector('.lp-plantuml-source')?.textContent).toBe('A -> B');
    expect(dom.querySelector('.lp-plantuml-note')?.textContent).toBe('PlantUML needs Java and plantuml.jar');
    expect(dom.querySelector('img')).toBeNull();
  });

  it('a failure shows the source and the message', async () => {
    const fake = fakeSurface();
    const dom = new PlantUmlWidget('A -> B', fake.surface).toDOM();
    fake.answer({ error: 'spawn java ENOENT' });
    await flush();
    expect(dom.querySelector('.lp-plantuml-source')?.textContent).toBe('A -> B');
    expect(dom.querySelector('.lp-plantuml-note')?.textContent).toBe('PlantUML: spawn java ENOENT');
  });

  it('the stop button cancels the render and leaves the source without a note', async () => {
    const fake = fakeSurface();
    const dom = new PlantUmlWidget('A -> B', fake.surface).toDOM();
    dom.querySelector<HTMLButtonElement>('.lp-stop')!.click();
    await flush();
    expect(fake.cancelled()).toBe(1);
    expect(dom.querySelector('.lp-plantuml-source')?.textContent).toBe('A -> B');
    expect(dom.querySelector('.lp-plantuml-note')).toBeNull();
  });

  it('cancels a render still running when the widget leaves the document, and compares by source', () => {
    const fake = fakeSurface();
    const widget = new PlantUmlWidget('A -> B', fake.surface);
    const dom = widget.toDOM();
    widget.destroy(dom);
    expect(fake.cancelled()).toBe(1);
    expect(widget.eq(new PlantUmlWidget('A -> B', fake.surface))).toBe(true);
    expect(widget.eq(new PlantUmlWidget('A -> C', fake.surface))).toBe(false);
  });
});
