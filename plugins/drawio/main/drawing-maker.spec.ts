import { describe, expect, it } from 'vitest';
import type { PageAnswer, PageJob } from '../shared/drawing-job';
import { DrawingMaker } from './drawing-maker';

const drawn = (svg: string): PageAnswer => ({ ok: true, data: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, xml: '' });

/** A window that answers when it is told to, or ends when its signal does, as the real one. */
function setUp(limitMs?: number) {
  const jobs: PageJob[] = [];
  const answers: ((answer: PageAnswer) => void)[] = [];
  const draw = (job: PageJob, signal: AbortSignal): Promise<PageAnswer> =>
    new Promise((resolve, reject) => {
      jobs.push(job);
      answers.push(resolve);
      signal.addEventListener('abort', () => reject(new Error('ended')));
    });
  return { jobs, answers, maker: new DrawingMaker(draw, () => true, limitMs) };
}

describe('DrawingMaker', () => {
  it('draws one at a time, and the next one also after one that failed', async () => {
    const { jobs, answers, maker } = setUp();
    const [first, second] = [maker.picture('<a/>', 'svg'), maker.picture('<b/>', 'svg')];
    await expect.poll(() => jobs.length).toBe(1);
    answers[0]!({ ok: false, reason: 'no-picture' });
    await expect(first).rejects.toThrow('no picture');
    await expect.poll(() => jobs.length).toBe(2);
    answers[1]!(drawn('<svg/>'));
    expect(await second).toBe('<svg/>');
  });

  it('ends a drawing that takes too long, or that nobody waits for any more', async () => {
    await expect(setUp(5).maker.picture('<a/>', 'svg')).rejects.toThrow('ended');
    const stop = new AbortController();
    const { jobs, maker } = setUp();
    const asked = maker.fromMermaid('graph LR', stop.signal);
    await expect.poll(() => jobs.length).toBe(1);
    stop.abort();
    await expect(asked).rejects.toThrow('ended');
  });

  it('ends what runs and what waits when the plugin goes', async () => {
    const { jobs, maker } = setUp();
    const asked = [maker.picture('<a/>', 'svg'), maker.picture('<b/>', 'svg')];
    await expect.poll(() => jobs.length).toBe(1);
    maker.close();
    expect((await Promise.allSettled(asked)).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(jobs).toHaveLength(1);
  });

  it('leaves no web address of a font in the picture', async () => {
    const { answers, maker } = setUp();
    const asked = maker.picture('<a/>', 'svg');
    await expect.poll(() => answers.length).toBe(1);
    const kept = '<style>@supports (color: red) { #a { --b: url(#c); } }</style>';
    answers[0]!(drawn(`<svg content="url(https://his.example)">${kept}<defs><style type="text/css">@font-face {font-family: "E";src: url("https://evil.example/f.woff")}</style></defs></svg>`));
    expect(await asked).toBe(`<svg content="url(https://his.example)">${kept}<defs></defs></svg>`);
  });
});
