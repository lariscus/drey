// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ViewProposalVerdict } from '../../../shared/plugin-api/renderer';
import type { ChatViewMeta } from '../shared/chat-note.js';
import { createViewCards } from './view-card';

type Api = Parameters<typeof createViewCards>[0];

const t = (key: string, params?: Record<string, unknown>): string => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

const VIEW: ChatViewMeta = {
  label: 'Review week',
  layout: { left: { size: 320, panels: ['calendar', 'files'] } },
  plan: {
    left: { size: 320, panels: ['Calendar', 'Files'] },
    right: { size: 360, panels: ['Assistant'] },
    columns: [{ tabs: [{ name: 'Garden plan 2027.md' }] }, { tabs: [{ name: 'main', kind: 'diff' }] }],
  },
  sentence: 'Two columns in the middle: the note beside the diff.',
};

function setup(verdict: ViewProposalVerdict = { ok: true, label: 'Review week', layout: {}, plan: { columns: [] }, viewId: 'view-1' }) {
  const keep = vi.fn(async () => verdict);
  const check = vi.fn();
  const api = { i18n: { t }, ui: { viewProposals: { keep, check, facts: vi.fn() } } } as unknown as Api;
  let rendered: HTMLElement | null = null;
  const cards = createViewCards(api, () => {
    rendered = draw();
  });
  const draw = (): HTMLElement => {
    const entry = cards.entry('chat.md|t1', VIEW);
    if (entry.kind !== 'custom') {
      throw new Error('not a custom entry');
    }
    return entry.render();
  };
  rendered = draw();
  return { keep, check, current: (): HTMLElement => rendered!, draw };
}

const texts = (node: HTMLElement, selector: string): string[] => [...node.querySelectorAll(selector)].map((n) => n.textContent ?? '');

describe('the card of a proposed view (req-746, board A view Pia defines)', () => {
  it('shows the name, who proposes it, the plan with its sizes, her sentence and the two actions', () => {
    const { current } = setup();
    const node = current();
    expect(node.querySelector('.view-card-title')?.textContent).toBe('Review week');
    expect(node.querySelector('.view-card-who')?.textContent).toBe('assistant.view.who');
    expect(texts(node, '.view-card-region > b')).toEqual(['320', '360']);
    expect(texts(node, '.view-card-region > span')).toEqual(['Calendar · Files', 'Assistant']);
    expect(texts(node, '.view-card-tab')).toEqual(['Garden plan 2027.mdassistant.view.note', 'maindiff']);
    expect(node.querySelector('.view-card-note')?.textContent).toBe('Two columns in the middle: the note beside the diff.');
    const buttons = [...node.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['assistant.view.keep', 'assistant.view.discard']);
    expect(buttons[0].classList.contains('primary')).toBe(true);
  });

  it('draws the regions in the proportions of their sizes, the bottom dock as a strip under them', () => {
    const { current } = setup();
    const regions = [...current().querySelectorAll<HTMLElement>('.view-card-row > .view-card-region')];
    expect(regions.map((r) => r.style.flex.split(' ')[0])).toEqual(['320', '634', '360']);
    expect(current().querySelector('.view-card-bottom')).toBeNull();
  });

  it('Keep as view hands the proposal to the host, which makes and opens the view; the actions go', async () => {
    const { keep, current } = setup();
    current().querySelector<HTMLButtonElement>('.view-card-actions .primary')!.click();
    await vi.waitFor(() => expect(current().querySelector('.view-card-actions')).toBeNull());
    expect(keep).toHaveBeenCalledWith({ label: 'Review week', layout: VIEW.layout });
  });

  it('a refusal at Keep stands as the card\'s sentence, and the actions stay', async () => {
    const { current } = setup({ ok: false, sentence: 'There is already a view named "Review week"; give this one another name.' });
    current().querySelector<HTMLButtonElement>('.view-card-actions .primary')!.click();
    await vi.waitFor(() => expect(current().querySelector('.view-card-note')?.textContent).toContain('There is already a view named'));
    expect(current().querySelector('.view-card-actions')).not.toBeNull();
  });

  it('Discard leaves nothing: the host is not asked and the card goes', () => {
    const { keep, check, current } = setup();
    current().querySelector<HTMLButtonElement>('.view-card-actions button:not(.primary)')!.click();
    expect(keep).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
    expect(current().hidden).toBe(true);
    expect(current().children).toHaveLength(0);
  });
});
