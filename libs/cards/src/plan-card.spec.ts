// @vitest-environment jsdom
// The spec reads the real catalog; the card itself only gets `t` from its host.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { i18n } from '../../../shared/i18n';
import type { PlanCardPart, PlanCardView } from '../../../shared/cards';
import type { PlanCardCallbacks } from '../../../shared/plugin-api/renderer';
import { createPlanCard } from './plan-card';

/** req-896: the one plan card's DOM. */
const deps = { t: i18n.t.bind(i18n) };

const part = (key: string, title: string, over: Partial<PlanCardPart> = {}): PlanCardPart => ({ key, title, state: 'proposed', profile: 'Build', cls: 'light', ...over });

const proposed: PlanCardView = {
  id: 'T-30',
  parts: [
    part('0', 'Scaffold: repository, solution and raster model'),
    part('1', 'Placement engine', { cls: 'standard', reason: 'This part moves a window into its cell and back.', after: ['Scaffold: repository, solution and raster model'], facts: [{ label: 'Changes', value: 'src/placement.cs', mono: true }], ticket: 'T-31' }),
    part('2', 'Layout store and editor', { removable: false }),
  ],
};

const running: PlanCardView = {
  id: 'T-30',
  parts: [
    part('0', 'Scaffold: repository, solution and raster model', { state: 'running', live: true, now: 'Running · step 2 of 3' }),
    part('1', 'Placement engine', { state: 'needs-you', cls: 'standard', now: 'Waits for your answer: several windows' }),
    part('2', 'Layout store and editor', { state: 'waiting', after: ['Placement engine'] }),
  ],
};

const done: PlanCardView = { id: 'T-30', parts: proposed.parts.map((p) => ({ key: p.key, title: p.title, state: 'done' as const, profile: 'Build', cls: p.cls ?? 'light', now: 'Merged into the order' })) };

const titlesOf = (root: HTMLElement): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('button.pc-part-title')];
const text = (root: HTMLElement, selector: string): string[] => [...root.querySelectorAll(selector)].map((node) => node.textContent ?? '');
const all = (over: Partial<PlanCardCallbacks> = {}): PlanCardCallbacks => ({ onAcceptAll: vi.fn(), onAccept: vi.fn(), onRemove: vi.fn(), onTalk: vi.fn(), onOpen: vi.fn(), ...over });

describe('the plan card', () => {
  afterEach(() => document.body.replaceChildren());

  it('proposed: the head counts the parts beside the order, each part its chip, Accept all at the foot', () => {
    const callbacks = all();
    const card = createPlanCard(proposed, deps, callbacks);
    expect(card.element.className).toBe('pc is-proposed');
    expect(text(card.element, '.pc-title')).toEqual(['3 parts proposed']);
    expect(text(card.element, '.pc-id')).toEqual(['T-30']);
    expect(text(card.element, '.pc-part-title')).toEqual(proposed.parts.map((p) => p.title));
    expect(text(card.element, '.pc-chip')).toEqual(['Build · light', 'Build · standard', 'Build · light']);
    expect(card.element.querySelectorAll('.pc-now')).toHaveLength(0);
    const accept = card.element.querySelector<HTMLButtonElement>('.pc-accept-all')!;
    expect(accept.textContent).toBe(i18n.t('cards.plan.accept_all'));
    accept.click();
    expect(callbacks.onAcceptAll).toHaveBeenCalledTimes(1);
  });

  it('proposed: ✓ and × name the part by its key; × is off on the part that must stay', () => {
    const callbacks = all();
    const card = createPlanCard(proposed, deps, callbacks);
    card.element.querySelectorAll<HTMLButtonElement>('.pc-accept')[1]!.click();
    expect(callbacks.onAccept).toHaveBeenCalledWith('1');
    const removes = [...card.element.querySelectorAll<HTMLButtonElement>('.pc-remove')];
    removes[0]!.click();
    expect(callbacks.onRemove).toHaveBeenCalledWith('0');
    expect(removes[2]!.disabled).toBe(true);
    expect(removes[2]!.getAttribute('aria-label')).toBe(i18n.t('cards.plan.remove_last'));
    expect(removes[0]!.getAttribute('aria-label')).toBe(i18n.t('cards.plan.remove', { title: proposed.parts[0]!.title }));
  });

  it('an action left out draws no control', () => {
    const card = createPlanCard(proposed, deps);
    expect(card.element.querySelector('.pc-foot')).toBeNull();
    expect(card.element.querySelector('.pc-act')).toBeNull();
    expect(card.element.querySelector('button.pc-id')).toBeNull();
  });

  it('running: a dot per state, what happens now per part, what a waiting part waits for; no foot', () => {
    const card = createPlanCard(running, deps, all());
    expect(card.element.className).toBe('pc is-running');
    expect(text(card.element, '.pc-title')).toEqual(['3 parts · 1 running · 1 needs you']);
    expect([...card.element.querySelectorAll('.pc-dot')].map((dot) => dot.className)).toEqual(['pc-dot is-run is-live', 'pc-dot is-need', 'pc-dot is-wait']);
    expect([...card.element.querySelectorAll('.pc-dot')].map((dot) => dot.getAttribute('aria-label'))).toEqual(['Running', 'Needs you', 'Waiting']);
    expect(text(card.element, '.pc-now')).toEqual(['Running · step 2 of 3', 'Waits for your answer: several windows', 'Waits for Placement engine']);
    expect(card.element.querySelector('.pc-foot')).toBeNull();
    expect(card.element.querySelector('.pc-act')).toBeNull();
  });

  it('done: every part merged, the head says all', () => {
    const card = createPlanCard(done, deps, all());
    expect(card.element.className).toBe('pc is-done');
    expect(text(card.element, '.pc-title')).toEqual(['3 parts · all merged']);
    expect([...card.element.querySelectorAll('.pc-dot')].every((dot) => dot.className === 'pc-dot is-done')).toBe(true);
    expect(text(card.element, '.pc-now')).toEqual(['Merged into the order', 'Merged into the order', 'Merged into the order']);
  });

  it('draws the accepted parts above the proposed ones, a line between them, and Accept the other N', () => {
    const view: PlanCardView = { id: 'T-30', parts: [proposed.parts[0]!, { ...running.parts[1]! }, proposed.parts[2]!], discardable: true };
    const card = createPlanCard(view, deps, all({ onDiscard: vi.fn() }));
    expect(text(card.element, '.pc-part-title')).toEqual(['Placement engine', proposed.parts[0]!.title, proposed.parts[2]!.title]);
    expect(card.element.querySelectorAll('.pc-parts > .pc-sep')).toHaveLength(1);
    expect(text(card.element, '.pc-title')).toEqual(['1 of 3 accepted · 2 proposed']);
    expect(text(card.element, '.pc-foot button')).toEqual(['Accept the other 2']);
  });

  it('Discard stands at the foot while nothing is accepted', () => {
    const onDiscard = vi.fn();
    const card = createPlanCard({ ...proposed, discardable: true }, deps, all({ onDiscard }));
    expect(text(card.element, '.pc-foot button')).toEqual([i18n.t('cards.plan.discard'), i18n.t('cards.plan.accept_all')]);
    card.element.querySelector<HTMLButtonElement>('.pc-discard')!.click();
    expect(onDiscard).toHaveBeenCalled();
  });

  it('while the Accept runs: one resting Accepting…, every action off', () => {
    const card = createPlanCard({ ...proposed, accepting: true }, deps, all());
    const foot = [...card.element.querySelectorAll<HTMLButtonElement>('.pc-foot button')];
    expect(foot.map((b) => [b.textContent, b.disabled])).toEqual([[i18n.t('cards.plan.accepting'), true]]);
    expect([...card.element.querySelectorAll<HTMLButtonElement>('.pc-act')].every((b) => b.disabled)).toBe(true);
  });

  it('setBusy rests every action and Accept all', () => {
    const card = createPlanCard(proposed, deps, all());
    card.setBusy(true);
    expect(card.element.querySelector<HTMLButtonElement>('.pc-accept-all')!.disabled).toBe(true);
    expect([...card.element.querySelectorAll<HTMLButtonElement>('.pc-accept')].every((b) => b.disabled)).toBe(true);
    card.setBusy(false);
    expect(card.element.querySelector<HTMLButtonElement>('.pc-accept-all')!.disabled).toBe(false);
  });

  it('a click on a title opens its reasoning: the prose, what it waits for, its facts, the links; again closes it', () => {
    const callbacks = all();
    const card = createPlanCard(proposed, deps, callbacks);
    const title = (): HTMLButtonElement => card.element.querySelector<HTMLButtonElement>('[data-key="1"] .pc-part-title')!;
    expect(title().getAttribute('aria-expanded')).toBe('false');
    expect(card.element.querySelector('[data-key="0"] .pc-part-title')!.tagName).toBe('SPAN');
    title().click();
    expect(callbacks.onOpen).not.toHaveBeenCalled();
    const why = card.element.querySelector<HTMLElement>('.pc-why')!;
    expect(title().getAttribute('aria-expanded')).toBe('true');
    expect(title().getAttribute('aria-controls')).toBe(why.id);
    expect(why.getAttribute('role')).toBe('region');
    expect(why.getAttribute('aria-labelledby')).toBe(title().id);
    expect(why.querySelector('.pc-reason')!.textContent).toBe('This part moves a window into its cell and back.');
    expect(text(why, '.pc-fact-key')).toEqual(['Waits for', 'Changes']);
    expect(why.querySelector('.pc-fact-value.is-mono')!.textContent).toBe('src/placement.cs');
    expect(text(why, '.pc-link')).toEqual([i18n.t('cards.plan.talk_link'), i18n.t('cards.plan.open_ticket')]);
    why.querySelectorAll<HTMLButtonElement>('.pc-link')[1]!.click();
    expect(callbacks.onOpen).toHaveBeenCalledWith('T-31');
    title().click();
    expect(card.element.querySelector('.pc-why')).toBeNull();
  });

  it('the reasoning stays open across an update; a part without reasoning opens its ticket', () => {
    const onOpen = vi.fn();
    const card = createPlanCard(proposed, deps, all({ onOpen }));
    titlesOf(card.element)[0]!.click();
    card.update({ ...proposed, parts: proposed.parts.map((p) => ({ ...p, state: 'waiting' as const })) });
    expect(card.element.querySelector('.pc-why')).not.toBeNull();
    card.update({ id: 'T-30', parts: [part('9', 'Order kept whole', { state: 'running', ticket: 'T-30' })] });
    titlesOf(card.element)[0]!.click();
    expect(onOpen).toHaveBeenCalledWith('T-30');
    card.toggleReasoning('9', true);
    expect(card.element.querySelector('.pc-why')).toBeNull();
  });

  it('keyboard: the arrows move between titles, Escape closes an open reasoning; a title with nothing to open is text', () => {
    const view: PlanCardView = { ...proposed, parts: [part('0', 'Scaffold', { reason: 'The ground.' }), proposed.parts[1]!, part('2', 'Store')] };
    const card = createPlanCard(view, deps, all());
    expect(card.element.querySelector('[data-key="2"] .pc-part-title')!.tagName).toBe('SPAN');
    document.body.append(card.element);
    const titles = titlesOf(card.element);
    titles[0]!.focus();
    titles[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(titlesOf(card.element)[1]);
    titlesOf(card.element)[1]!.click();
    expect(document.activeElement).toBe(titlesOf(card.element)[1]);
    titlesOf(card.element)[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card.element.querySelector('.pc-why')).toBeNull();
    titlesOf(card.element)[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(titlesOf(card.element)[0]);
  });

  it('the chip opens the host\'s pick where the part allows it; the order\'s id opens the order', () => {
    const onChip = vi.fn();
    const onOpen = vi.fn();
    const card = createPlanCard({ id: 'T-30', parts: [part('0', 'A', { chipPick: true }), part('1', 'B')] }, deps, all({ onChip, onOpen }));
    const chips = [...card.element.querySelectorAll<HTMLElement>('.pc-chip')];
    expect(chips.map((chip) => chip.tagName)).toEqual(['BUTTON', 'SPAN']);
    expect(chips[0]!.getAttribute('aria-haspopup')).toBe('menu');
    chips[0]!.click();
    expect(onChip).toHaveBeenCalledWith('0', chips[0]);
    card.element.querySelector<HTMLButtonElement>('button.pc-id')!.click();
    expect(onOpen).toHaveBeenCalledWith('T-30');
  });

  it('the talk: its count, its mark, and the host\'s element under the part', () => {
    const onTalk = vi.fn();
    const below = (key: string): HTMLElement | null => (key === '1' ? Object.assign(document.createElement('div'), { className: 'host-thread' }) : null);
    const card = createPlanCard({ id: 'T-30', parts: [part('0', 'A'), part('1', 'B', { comments: 2, mark: 'Revised', talking: true })] }, deps, all({ onTalk, below }));
    const count = card.element.querySelector<HTMLButtonElement>('.pc-count')!;
    expect(count.textContent).toBe('2');
    expect(count.getAttribute('aria-expanded')).toBe('true');
    expect(count.getAttribute('aria-label')).toBe('2 messages on B');
    expect(text(card.element, '.pc-mark')).toEqual(['Revised']);
    const host = card.element.querySelector('.host-thread')!;
    expect(host.previousElementSibling?.getAttribute('data-key')).toBe('1');
    count.click();
    expect(onTalk).toHaveBeenCalledWith('1');
  });

  it('labels the card with the order\'s name when the host gives one', () => {
    const card = createPlanCard({ ...proposed, name: 'nuts.md' }, deps);
    expect(card.element.getAttribute('role')).toBe('group');
    expect(card.element.getAttribute('aria-label')).toBe('nuts.md · T-30');
    expect(card.element.querySelector('.pc-parts')!.getAttribute('role')).toBe('list');
  });
});
