import { describe, expect, it, vi } from 'vitest';
import type { MetaBarItem } from '../../../shared/plugin-api/renderer';
import { createReviewBar, REVIEW_ICON, reviewItemOf, STOP_ICON, type ReviewBarDoc, type ReviewBarPorts } from './review-bar';
import type { ReviewState } from './review-runner';

const CONCEPT = '---\nkind: concept\n---\n# Level\n';

function harness(docs: ReviewBarDoc[], over: Partial<ReviewBarPorts> = {}, chatCounts: Record<string, number> = {}) {
  const items = new Map<string, MetaBarItem | null>();
  const set = vi.fn((vaultId: string, path: string, item: MetaBarItem | null) => items.set(`${vaultId}/${path}`, item));
  const states = new Map<string, ReviewState>();
  const ports: ReviewBarPorts = {
    documents: () => docs,
    setItem: set,
    llmEnabled: () => true,
    state: (vaultId, path) => states.get(`${vaultId}/${path}`) ?? null,
    pick: vi.fn(),
    stop: vi.fn(),
    forget: vi.fn(),
    chatCount: (vaultId, path) => chatCounts[`${vaultId}/${path}`] ?? 0,
    openChat: vi.fn(),
    ...over,
  };
  return { bar: createReviewBar(ports), items, set, states, ports };
}

describe('req-813: Chat · n on a document\'s bar', () => {
  it('gives a document with chats the button, a concept beside Review, and a document without chats nothing', () => {
    const h = harness(
      [
        { vaultId: 'v1', path: 'plain.md', kind: 'text', buffer: '# Plain\n' },
        { vaultId: 'v1', path: 'none.md', kind: 'text', buffer: '# None\n' },
        { vaultId: 'v1', path: 'level.md', kind: 'text', buffer: CONCEPT },
      ],
      {},
      { 'v1/plain.md': 2, 'v1/level.md': 1 },
    );
    h.bar.refresh();
    expect([...h.items.keys()].sort()).toEqual(['v1/level.md', 'v1/plain.md']);
    const plain = h.items.get('v1/plain.md');
    expect(plain).toMatchObject({ labelKey: '', params: { count: 2 }, extraButtons: [{ labelKey: 'assistant.bar.chat' }] });
    expect(plain?.button).toBeUndefined();
    plain?.extraButtons?.[0]?.run();
    expect(h.ports.openChat).toHaveBeenCalledWith('v1', 'plain.md');
    expect(h.items.get('v1/level.md')).toMatchObject({ button: { labelKey: 'assistant.review' }, extraButtons: [{ labelKey: 'assistant.bar.chat' }] });
  });
});

describe('req-698: the Review line on a concept\'s bar', () => {
  it('gives every open concept one icon button, Review, and nothing to other notes', () => {
    const h = harness([
      { vaultId: 'v1', path: 'level.md', kind: 'text', buffer: CONCEPT },
      { vaultId: 'v1', path: 'plain.md', kind: 'text', buffer: '# Plain\n' },
      { vaultId: null, path: 'scratch.md', kind: 'text', buffer: CONCEPT },
    ]);
    h.bar.refresh();
    expect([...h.items.keys()]).toEqual(['v1/level.md']);
    const item = h.items.get('v1/level.md');
    expect(item).toMatchObject({ labelKey: '', button: { labelKey: 'assistant.review', icon: REVIEW_ICON } });
    item?.button?.run();
    expect(h.ports.pick).toHaveBeenCalledWith('v1', 'level.md');
  });

  it('says which pass runs and stops them while a review runs; a failure in the problem tone', () => {
    const run = { pick: vi.fn(), stop: vi.fn() };
    const running = reviewItemOf({ kind: 'running', profile: 'UX review', index: 1, count: 3 }, true, run);
    expect(running).toMatchObject({ labelKey: 'assistant.review.running', params: { profile: 'UX review', index: 2, count: 3 }, tone: 'busy', button: { labelKey: 'assistant.review.stop', icon: STOP_ICON } });
    running.button?.run();
    expect(run.stop).toHaveBeenCalled();
    const failed = reviewItemOf({ kind: 'failed', profile: 'UX review', message: 'x' }, true, run);
    expect(failed).toMatchObject({ labelKey: 'assistant.review.failed', tone: 'problem', button: { labelKey: 'assistant.review' } });
    // D-314's second review: passes in their chats whose later steps failed are no failed review.
    const written = reviewItemOf({ kind: 'written', profile: 'UX review', message: 'the turn manifest: disk full' }, true, run);
    expect(written).toMatchObject({ labelKey: 'assistant.review.after_write', params: { profile: 'UX review', reason: 'the turn manifest: disk full' }, tone: 'problem' });
  });

  it('with the model off, Review stays and is disabled with the reason', () => {
    expect(reviewItemOf(null, false, { pick: vi.fn(), stop: vi.fn() }).button).toMatchObject({ disabledKey: 'assistant.review.off' });
  });

  it('sets a line only when it changed, and removes it when the note is no concept or closed', () => {
    const docs: ReviewBarDoc[] = [{ vaultId: 'v1', path: 'level.md', kind: 'text', buffer: CONCEPT }];
    const h = harness(docs);
    h.bar.refresh();
    h.bar.refresh();
    expect(h.set).toHaveBeenCalledTimes(1);
    h.states.set('v1/level.md', { kind: 'running', profile: 'UX review', index: 0, count: 1 });
    h.bar.refresh();
    expect(h.set).toHaveBeenCalledTimes(2);
    docs[0] = { ...docs[0], buffer: '# Level\n' };
    h.bar.refresh();
    expect(h.items.get('v1/level.md')).toBeNull();
    expect(h.ports.forget).toHaveBeenCalledWith('v1', 'level.md');
  });
});
