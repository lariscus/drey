// @vitest-environment jsdom
import * as fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagramBlock, type DiagramRender } from './transcript-diagram';
import { DiagramFrame, DRAW_LIMIT_MS, frameResult } from './diagram-frame';

/**
 * An answer loads nothing from the network. Its diagrams are drawn in a sandboxed page whose policy lets nothing load
 * (`e2e/answer-diagram.spec.ts` draws there); what comes out is looked at before the app shows it.
 */
const REMOTE = 'https://evil.example/x.png?q=secret';
const PLAIN: Record<string, string> = {
  'a flowchart': 'flowchart LR\n  A[Read image] -->|yes| B{Icon set?}\n  style A fill:#fff,stroke:#333',
  'a line break': 'flowchart LR\n  A["one<br/>two"] --> B',
  'a node shape': 'flowchart LR\n  A@{ shape: cyl, label: "Store" } --> B',
  'a link to click': 'flowchart LR\n  A --> B\n  click A href "https://example.com" "Open"',
  'a sequence': 'sequenceDiagram\n  Alice->>Bob: Hello\n  Note over Bob: thinks of an icon',
  'a class diagram': 'classDiagram\n  Animal <|-- Duck\n  Animal : +int age',
  'a label like a css function': 'flowchart LR\n  src(Source) --> image(Image) --> url(URL)',
  'a label with a tag in brackets': 'flowchart LR\n  A["Docker image (latest)"] --> B["fetch url (GET)"]',
  'a method that takes an address': 'classDiagram\n  class Client {\n    +url(string)\n    +image(string)\n  }',
  'a theme directive': '%%{init: {"theme": "forest"}}%%\nflowchart LR\n  A-->B',
};

const deps = (render: (source: string) => Promise<DiagramRender>) => ({
  t: ((key: string) => key) as never,
  render,
});
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('a diagram of an answer and the network', () => {
  it('says so, and shows the source, when the page that drew it was asked for an address', async () => {
    const block = diagramBlock(deps(async () => ({ remote: true })), 'flowchart LR', () => document.createElement('pre'));
    await settle();
    expect(block.querySelector('.tx-diagram-error')?.textContent).toBe('transcript.diagram_remote');
    expect(block.querySelector('pre')).not.toBeNull();
  });

  it.each(Object.entries(PLAIN))('is drawn with %s', async (_name, source) => {
    const block = diagramBlock(deps(async () => ({ svg: '<svg><text>src(Source) url (GET)</text></svg>' })), source, () => document.createElement('pre'));
    await settle();
    expect(block.querySelector('.tx-diagram-svg')).not.toBeNull();
  });

  it('shows no drawing that would still load something', async () => {
    const svgs = [
      `<svg><image href="${REMOTE}"/></svg>`,
      `<svg><style>@import "${REMOTE}";</style></svg>`,
      `<svg><rect style="fill:url(${REMOTE})"/></svg>`,
      `<svg><foreignObject><img src="${REMOTE}"></foreignObject></svg>`,
      `<svg><a href="#"><rect style="fill:u\\72l(${REMOTE})"/></a></svg>`,
      `<svg><a style="background:url(${REMOTE})">x</a></svg>`,
      `<svg><image><set attributeName="href" to="${REMOTE}"/></image></svg>`,
      `<svg><rect fill="url( ${REMOTE} )"/></svg>`,
      `<svg><foreignObject><img srcset="#x 0.01x, data:image/gif;base64,R0 1x, ${REMOTE} 1.1x"></foreignObject></svg>`,
      `<svg><foreignObject><img sizes="1px" srcset="#x 0w"></foreignObject></svg>`,
      `<svg><foreignObject><picture><source media="(min-width: 1500px)"><img src="data:image/gif;base64,R0"></picture></foreignObject></svg>`,
      `<svg><foreignObject><link rel="preload" href="${REMOTE}"></foreignObject></svg>`,
    ];
    for (const svg of svgs) {
      const block = diagramBlock(deps(async () => ({ svg })), 'flowchart LR\n  A-->B', () => document.createElement('pre'));
      await settle();
      expect(block.querySelector('.tx-diagram-svg')).toBeNull();
      expect(block.querySelector('.tx-diagram-error')?.textContent).toBe('transcript.diagram_remote');
    }
    const kept = diagramBlock(deps(async () => ({ svg: '<svg><a href="https://example.com"><path marker-end="url(#arrow)" style="fill:url(#g)"/></a></svg>' })), 'flowchart LR\n  A-->B', () => document.createElement('pre'));
    await settle();
    expect(kept.querySelector('.tx-diagram-svg')).not.toBeNull();
  });
});

/** Answers the frame's messages as `answer` says; a diagram without an answer is one that never ends. */
function serve(frame: HTMLIFrameElement, answer: (source: string) => object | null): void {
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(((_text: string, _to: string, [port]: MessagePort[]) => {
    port!.onmessage = ({ data }) => {
      const said = answer(data.source);
      if (said !== null) {
        port!.postMessage({ id: data.id, remote: false, ...said });
      }
    };
    port!.postMessage({ ready: true });
  }) as never);
  frame.dispatchEvent(new Event('load'));
}
const frameNow = async (not?: HTMLIFrameElement): Promise<HTMLIFrameElement> =>
  vi.waitFor(() => {
    const [frame, ...more] = [...document.querySelectorAll('iframe')];
    expect(more).toEqual([]);
    expect(frame).toBeDefined();
    expect(frame).not.toBe(not);
    return frame!;
  });

describe('the page that draws', () => {
  afterEach(() => (vi.useRealTimers(), document.body.replaceChildren()));

  it('may load the app\u2019s two scripts and pictures that are data, nothing else', () => {
    const page = new DOMParser().parseFromString(fs.readFileSync('public/diagram-frame.html', 'utf8'), 'text/html');
    const policy = page.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '';
    expect(policy.split('; ')).toEqual(["default-src 'none'", "script-src 'self'", "style-src 'unsafe-inline'", 'img-src data:', "base-uri 'none'", "form-action 'none'"]);
    expect(page.querySelector('script')!.compareDocumentPosition(page.querySelector('meta[http-equiv]')!)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  it('that does not come up is an error, and is tried again with the next diagram', async () => {
    vi.useFakeTimers();
    const diagrams = new DiagramFrame();
    const first = diagrams.draw('pie', {});
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(first).resolves.toEqual({ error: '' });
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    void diagrams.draw('pie', {});
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('is framed without the app\u2019s origin, once for every diagram, and answers through its port', async () => {
    const diagrams = new DiagramFrame();
    const [first, second] = [diagrams.draw('flowchart LR', {}), diagrams.draw('pie', {})];
    const frame = await frameNow();
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    serve(frame, (source) => (source === 'pie' ? { error: 'EncodingError', remote: true } : { svg: '<svg/>' }));
    await expect(first).resolves.toEqual({ svg: '<svg/>' });
    await expect(second).resolves.toEqual({ remote: true });
    await expect(frameNow()).resolves.toBe(frame);
    expect(frameResult({ id: 1, error: 'Parse error', remote: false })).toEqual({ error: 'Parse error' });
  });

  it.each([
    ['never ends', async () => vi.advanceTimersByTimeAsync(DRAW_LIMIT_MS)],
    ['reloads its page', async (frame: HTMLIFrameElement) => void frame.dispatchEvent(new Event('load'))],
  ])('gives up on a diagram that %s, and draws those behind it in a new page', async (_what, happens) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const diagrams = new DiagramFrame();
    const drawn = [diagrams.draw('endless', {}), diagrams.draw('pie', {})];
    const frame = await frameNow();
    serve(frame, () => null);
    await new Promise((done) => setImmediate(done));
    await happens(frame);
    await expect(drawn[0]).resolves.toEqual({ error: '' });
    const fresh = await frameNow(frame);
    serve(fresh, () => ({ svg: '<svg/>' }));
    await expect(drawn[1]).resolves.toEqual({ svg: '<svg/>' });
  });

  it('that reloads between two diagrams is replaced before the next', async () => {
    const diagrams = new DiagramFrame();
    const first = diagrams.draw('pie', {});
    const frame = await frameNow();
    serve(frame, () => ({ svg: '<svg/>' }));
    await first;
    frame.dispatchEvent(new Event('load'));
    const next = diagrams.draw('pie', {});
    serve(await frameNow(frame), () => ({ svg: '<svg/>' }));
    await expect(next).resolves.toEqual({ svg: '<svg/>' });
  });

  it('tries a diagram that never ends once, however often the answer is written anew', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const diagrams = new DiagramFrame();
    const drawn = [diagrams.draw('endless', {}), diagrams.draw('endless', {})];
    serve(await frameNow(), () => null);
    await new Promise((done) => setImmediate(done));
    await vi.advanceTimersByTimeAsync(DRAW_LIMIT_MS);
    await expect(Promise.all(drawn)).resolves.toEqual([{ error: '' }, { error: '' }]);
    await expect(diagrams.draw('endless', {})).resolves.toEqual({ error: '' });
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('skips a block the answer no longer shows, and draws one that is not shown yet', async () => {
    const diagrams = new DiagramFrame();
    const [gone, stays, early] = [document.createElement('div'), document.createElement('div'), document.createElement('div')];
    const drawn = [diagrams.draw('first', {}, stays), diagrams.draw('gone', {}, gone), diagrams.draw('early', {}, early)];
    document.body.append(gone, stays);
    const frame = await frameNow();
    gone.remove();
    const asked: string[] = [];
    serve(frame, (source) => (asked.push(source), { svg: '<svg/>' }));
    await Promise.all(drawn);
    expect(asked).toEqual(['first', 'early']);
  });

  it('counts the limit from when a diagram begins, not while it waits', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const diagrams = new DiagramFrame();
    const drawn = [diagrams.draw('slow', {}), diagrams.draw('slow', {})];
    const ask: (() => void)[] = [];
    const frame = await frameNow();
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(((_text: string, _to: string, [port]: MessagePort[]) => {
      port!.onmessage = ({ data }) => void ask.push(() => port!.postMessage({ id: data.id, svg: '<svg/>', remote: false }));
      port!.postMessage({ ready: true });
    }) as never);
    frame.dispatchEvent(new Event('load'));
    for (const one of drawn) {
      await vi.waitFor(() => expect(ask).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(DRAW_LIMIT_MS - 1000);
      ask.shift()!();
      await expect(one).resolves.toEqual({ svg: '<svg/>' });
    }
  });
});
