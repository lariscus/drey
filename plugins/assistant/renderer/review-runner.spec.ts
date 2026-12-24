import { describe, expect, it, vi } from 'vitest';
import type { AskRequest } from '../shared/ask';
import type { ReviewProfileSpec } from '../shared/review-handover';
import { createReviewRunner, type ReviewRunPorts } from './review-runner';

const ARCH: ReviewProfileSpec = { id: 'a', label: 'Architecture review', instructions: 'Look at the parts.' };
const UX: ReviewProfileSpec = { id: 'u', label: 'UX review', instructions: 'Walk through it.' };

/** A deferred ask per call, so a spec decides when each pass ends. */
function harness(over: Partial<ReviewRunPorts> = {}) {
  const asks: { request: AskRequest; taskId: string; resolve(): void; reject(error: Error): void }[] = [];
  let id = 0;
  const ports: ReviewRunPorts = {
    llmEnabled: () => true,
    noteDoc: (vaultId, path) => ({ vaultId, path, body: '---\nkind: concept\n---\n# Level\n' }),
    ask: (request, taskId) =>
      new Promise((resolve, reject) => {
        asks.push({ request, taskId, resolve: () => resolve({ chatPath: `chats/${taskId}.md`, outcome: { kind: 'answer', text: 'Done.' } }), reject });
      }),
    cancel: vi.fn(async () => true),
    question: (profile, path) => `Review ${path} from the ${profile.label} point of view`,
    landed: vi.fn(),
    newId: () => `t${++id}`,
    changed: vi.fn(),
    ...over,
  };
  const runner = createReviewRunner(ports);
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  return { runner, ports, asks, settle };
}

describe('req-698: the review runner', () => {
  it('runs the picked profiles one after another, each a fresh pass in a new chat with its hand-over and signature', async () => {
    const h = harness();
    expect(h.runner.start('v1', 'level.md', [ARCH, UX])).toBe(true);
    await h.settle();
    expect(h.asks).toHaveLength(1);
    expect(h.runner.state('v1', 'level.md')).toEqual({ kind: 'running', profile: 'Architecture review', index: 0, count: 2 });
    const first = h.asks[0].request;
    expect(first).toMatchObject({
      question: 'Review level.md from the Architecture review point of view',
      chatPath: null,
      noteKey: 'v1::level.md',
      web: false,
      author: 'Architecture review',
      note: { path: 'level.md', vaultId: 'v1' },
    });
    expect(first.review).toContain('Point of view: Architecture review');
    expect(first).not.toHaveProperty('model');
    expect(first).not.toHaveProperty('crew');

    h.asks[0].resolve();
    await h.settle();
    expect(h.ports.landed).toHaveBeenCalledWith('chats/t1.md');
    expect(h.asks).toHaveLength(2);
    expect(h.asks[1].request.author).toBe('UX review');
    expect(h.runner.state('v1', 'level.md')).toMatchObject({ profile: 'UX review', index: 1 });

    h.asks[1].resolve();
    await h.runner.idle();
    expect(h.runner.state('v1', 'level.md')).toBeNull();
  });

  it('Stop cancels the running pass and drops the rest', async () => {
    const h = harness();
    h.runner.start('v1', 'level.md', [ARCH, UX]);
    await h.settle();
    h.runner.stop('v1', 'level.md');
    expect(h.ports.cancel).toHaveBeenCalledWith('t1');
    expect(h.runner.state('v1', 'level.md')).toBeNull();
    h.asks[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await h.runner.idle();
    expect(h.asks).toHaveLength(1);
    expect(h.runner.state('v1', 'level.md')).toBeNull();
  });

  it('a failed pass says which one and ends the review; the next start clears it', async () => {
    const h = harness();
    h.runner.start('v1', 'level.md', [ARCH, UX]);
    await h.settle();
    h.asks[0].reject(new Error('HTTP 500'));
    await h.runner.idle();
    expect(h.asks).toHaveLength(1);
    expect(h.runner.state('v1', 'level.md')).toEqual({ kind: 'failed', profile: 'Architecture review', message: 'HTTP 500' });
    expect(h.runner.start('v1', 'level.md', [UX])).toBe(true);
    expect(h.runner.state('v1', 'level.md')).toMatchObject({ kind: 'running', profile: 'UX review' });
  });

  it("D-314's review (L2): a pass in its chat whose later steps failed runs on, and the bar says so at the end", async () => {
    const lines: string[] = [];
    const h = harness({
      ask: (_request, taskId) => Promise.resolve({ chatPath: `chats/${taskId}.md`, outcome: { kind: 'answer', text: 'Done.' }, afterWrite: [{ step: 'manifest', reason: 'disk full' }] }),
      afterWriteReason: (failed) => (lines.push(failed[0]!.reason ?? ''), `failed after: ${failed[0]!.reason}`),
    });
    h.runner.start('v1', 'level.md', [ARCH, UX]);
    await h.runner.idle();
    expect(h.ports.landed).toHaveBeenCalledTimes(2);
    expect(lines).toEqual(['disk full', 'disk full']);
    expect(h.runner.state('v1', 'level.md')).toEqual({ kind: 'written', profile: 'UX review', message: 'failed after: disk full' });
  });

  it('starts nothing with the model off, without a pick, or while the note is under review; another note runs beside it', async () => {
    expect(harness({ llmEnabled: () => false }).runner.start('v1', 'level.md', [ARCH])).toBe(false);
    const h = harness();
    expect(h.runner.start('v1', 'level.md', [])).toBe(false);
    expect(h.runner.start('v1', 'level.md', [ARCH])).toBe(true);
    expect(h.runner.start('v1', 'level.md', [UX])).toBe(false);
    expect(h.runner.start('v1', 'other.md', [UX])).toBe(true);
    await h.settle();
    expect(h.asks.map((a) => a.request.note?.path)).toEqual(['level.md', 'other.md']);
  });

  it('a note closed before its next pass ends the review without asking', async () => {
    let open = true;
    const h = harness({ noteDoc: (vaultId, path) => (open ? { vaultId, path, body: '# A\n' } : null) });
    h.runner.start('v1', 'level.md', [ARCH, UX]);
    await h.settle();
    open = false;
    h.asks[0].resolve();
    await h.runner.idle();
    expect(h.asks).toHaveLength(1);
    expect(h.runner.state('v1', 'level.md')).toBeNull();
  });
});
