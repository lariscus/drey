// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ConversationCard } from '../../../../shared/plugin-api/renderer';
import { isRichCard, proposalNode } from './target-card';

const targets = () => ({ busy: () => false, act: vi.fn(() => Promise.resolve()) });

describe('the answer written on a card (SDK 1.65)', () => {
  const card: ConversationCard = { id: 'n-3', kind: 'card', title: 'An agent has a question', text: 'T-0141 · Ben: Which shortcut?', reply: { field: 'Your answer', send: 'Send answer' }, actions: [] };

  it('draws a field and a button under the body; the button waits for text', () => {
    const node = proposalNode(targets(), card);
    const input = node.querySelector<HTMLInputElement>('input.target-card-field')!;
    const button = node.querySelector<HTMLButtonElement>('.target-card-reply button')!;
    expect(input.getAttribute('aria-label')).toBe('Your answer');
    expect(button.textContent).toBe('Send answer');
    expect(button.disabled).toBe(true);
    input.value = 'Ctrl+K';
    input.dispatchEvent(new Event('input'));
    expect(button.disabled).toBe(false);
  });

  it('sends the trimmed text to the card as a `reply`, from the button and from Enter — never an empty one', () => {
    const act = vi.fn(() => Promise.resolve());
    const node = proposalNode({ busy: () => false, act }, card);
    const input = node.querySelector<HTMLInputElement>('input.target-card-field')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(act).not.toHaveBeenCalled();
    input.value = '  Ctrl+K ';
    input.dispatchEvent(new Event('input'));
    node.querySelector<HTMLButtonElement>('.target-card-reply button')!.click();
    expect(act).toHaveBeenLastCalledWith('n-3', 'reply', 'Ctrl+K');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(act).toHaveBeenCalledTimes(2);
  });

  it('is disabled while the target works, and a card without `reply` draws none', () => {
    const node = proposalNode({ busy: () => true, act: vi.fn(() => Promise.resolve()) }, card);
    expect(node.querySelector<HTMLInputElement>('input.target-card-field')!.disabled).toBe(true);
    expect(proposalNode(targets(), { ...card, reply: undefined }).querySelector('input')).toBeNull();
  });
});

describe('the proposal card', () => {
  it('draws a card without the 1.55 fields exactly as before: text, note, buttons', () => {
    const card: ConversationCard = {
      id: 'c1',
      kind: 'card',
      text: 'Split it?',
      note: 'Decided.',
      actions: [{ id: 'go', label: 'Go', tone: 'primary' }, { id: 'no', label: 'No' }],
    };
    const node = proposalNode(targets(), card);
    expect(isRichCard(card)).toBe(false);
    expect(node.className).toBe('target-card');
    expect([...node.children].map((child) => child.className)).toEqual(['target-card-text', 'target-card-note', 'target-card-actions']);
  });

  it('draws the title with its dot, the rows, the note, the buttons and the meta line in that order', () => {
    const act = vi.fn(() => Promise.resolve());
    const card: ConversationCard = {
      id: 'c2',
      kind: 'card',
      title: 'Checkpoint',
      dot: 'attention',
      text: '',
      rows: [{ text: 'T-0119 · build', dot: 'negative' }],
      note: 'Autopilot paused',
      actions: [{ id: 'release', label: 'Release', tone: 'primary' }],
      meta: 'Mission Control · 14:02',
    };
    const node = proposalNode({ busy: () => false, act }, card);
    expect(node.classList.contains('target-card-rich')).toBe(true);
    expect([...node.children].map((child) => child.className)).toEqual([
      'target-card-title',
      'target-card-rows',
      'target-card-note',
      'target-card-actions',
      'target-card-meta',
    ]);
    expect(node.querySelector('.target-card-dot')!.getAttribute('data-tone')).toBe('attention');
    expect(node.querySelector('.target-card-row .target-card-dot')!.getAttribute('data-tone')).toBe('negative');
    node.querySelector<HTMLButtonElement>('.target-card-btn')!.click();
    expect(act).toHaveBeenCalledWith('c2', 'release');
  });

  it('keeps an early-stop body between the title and the rows', () => {
    const node = proposalNode(targets(), { id: 'c3', kind: 'card', title: 'Stopped early', dot: 'negative', text: '3 of 6 gates were red.', rows: [{ text: 'T-0124', dot: 'negative' }] });
    expect([...node.children].map((child) => child.className)).toEqual(['target-card-title', 'target-card-text', 'target-card-rows']);
  });

  it('draws the 1.56 chips under the body, before the buttons (board 10u: the quota stop, the burn rate)', () => {
    const card: ConversationCard = {
      id: 'c4',
      kind: 'card',
      title: 'Burn rate reached · 20 % of the week today',
      dot: 'attention',
      text: 'Nothing new starts until 00:00. Running steps finish.',
      chips: ['spent 21 %', 'resumes 00:00'],
      actions: [{ id: 'wait', label: 'Wait', tone: 'primary' }, { id: 'allow_once', label: 'Allow today once' }],
      meta: 'Mission Control · 22:40',
    };
    const node = proposalNode(targets(), card);
    expect(isRichCard({ id: 'x', kind: 'card', text: 'x', chips: ['a'] })).toBe(true);
    expect([...node.children].map((child) => child.className)).toEqual(['target-card-title', 'target-card-text', 'target-card-chips', 'target-card-actions', 'target-card-meta']);
    expect([...node.querySelectorAll('.target-card-chip')].map((chip) => chip.textContent)).toEqual(['spent 21 %', 'resumes 00:00']);
  });
});

describe('lines decided one by one (SDK 1.94, req-550)', () => {
  const card: ConversationCard = {
    id: 'memory',
    kind: 'card',
    title: 'Memory',
    text: '',
    lines: [
      { id: 'l-1', text: 'Reviews go to Ralf first.', sub: 'Conversation · yesterday', actions: [{ id: 'keep', label: 'Keep', icon: 'check' }, { id: 'drop', label: 'Drop', icon: 'x' }] },
      { id: 'l-2', text: 'Tests run before a review.', actions: [{ id: 'keep', label: 'Keep', icon: 'check' }] },
    ],
    actions: [{ id: 'keep-all', label: 'Keep all', tone: 'primary' }],
  };

  it('draws each line with its quieter line and icon-only buttons named by title and aria-label', () => {
    const node = proposalNode(targets(), card);
    const lines = [...node.querySelectorAll('.target-card-line')];
    expect(lines.map((line) => line.querySelector('.target-card-line-main')?.textContent)).toEqual(['Reviews go to Ralf first.', 'Tests run before a review.']);
    expect(lines[0]!.querySelector('.target-card-line-sub')?.textContent).toBe('Conversation · yesterday');
    expect(lines[1]!.querySelector('.target-card-line-sub')).toBeNull();
    const buttons = [...lines[0]!.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.map((b) => [b.title, b.getAttribute('aria-label'), b.textContent, b.querySelector('svg') !== null])).toEqual([
      ['Keep', 'Keep', '', true],
      ['Drop', 'Drop', '', true],
    ]);
  });

  it('a line button acts on the card with the line id; the card button acts as before', () => {
    const act = vi.fn(() => Promise.resolve());
    const node = proposalNode({ busy: () => false, act }, card);
    node.querySelectorAll<HTMLButtonElement>('.target-card-line')[1]!.querySelector('button')!.click();
    expect(act).toHaveBeenCalledWith('memory', 'keep', 'l-2');
    node.querySelector<HTMLButtonElement>('.target-card-actions button')!.click();
    expect(act).toHaveBeenLastCalledWith('memory', 'keep-all');
  });
});

describe("the requirement card's parts (SDK 1.107, req-653)", () => {
  it('draws the glyph before the title, the tag, and the tracked preview with ins and del runs', () => {
    const card: ConversationCard = {
      id: 'p-1',
      kind: 'card',
      icon: 'file-text',
      title: 'Add to concept · csv-export.md',
      tag: 'Changes the concept · an interface',
      text: 'Your words · Run it in the background.',
      tracked: [[{ text: 'The export runs ' }, { text: 'while the owner waits', change: 'del' }, { text: 'as a background job', change: 'ins' }, { text: '.' }]],
      actions: [],
    };
    expect(isRichCard(card)).toBe(true);
    const node = proposalNode(targets(), card);
    expect(node.querySelector('.target-card-title svg')).not.toBeNull();
    expect(node.querySelector('.target-card-tag')?.textContent).toBe('Changes the concept · an interface');
    const row = node.querySelector('.target-card-tracked-row')!;
    expect(row.textContent).toBe('The export runs while the owner waitsas a background job.');
    expect(row.querySelector('del.target-card-del')?.textContent).toBe('while the owner waits');
    expect(row.querySelector('ins.target-card-ins')?.textContent).toBe('as a background job');
  });

  it('an unknown icon name draws no glyph', () => {
    const node = proposalNode(targets(), { id: 'p', kind: 'card', icon: 'nope', title: 'T', text: '', actions: [] });
    expect(node.querySelector('.target-card-title svg')).toBeNull();
  });
});

describe('who works on it, the folded facts and a card that is only its buttons (SDK 1.109, req-670)', () => {
  it('draws the who line under the body and the facts in a closed fold after the visible rows', () => {
    const card: ConversationCard = { id: 'p-1', kind: 'card', kicker: 'Create and start', title: 'Delivery: basket', text: 'A basket the arrow keys move.', who: 'Ben → You', rows: [{ text: 'No repository', dot: 'negative' }], details: { label: 'Details', rows: [{ text: 'Project: Arcade' }] }, actions: [] };
    const node = proposalNode(targets(), card);
    expect(isRichCard(card)).toBe(true);
    expect(node.querySelector('.target-card-who')?.textContent).toBe('Ben → You');
    expect(node.firstElementChild?.className).toBe('target-card-kicker');
    expect(node.firstElementChild?.textContent).toBe('Create and start');
    const fold = node.querySelector<HTMLDetailsElement>('details.target-card-details')!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector('summary')?.textContent).toBe('Details');
    expect(fold.textContent).toContain('Project: Arcade');
    expect(node.querySelector(':scope > .target-card-rows')?.textContent).toContain('No repository');
  });

  it('a bare card is its buttons only: no surface class, no empty body', () => {
    const act = vi.fn(() => Promise.resolve());
    const node = proposalNode({ busy: () => false, act }, { id: 'confirm-all:p-1,p-2', kind: 'card', text: '', bare: true, actions: [{ id: 'confirm-all', label: 'Confirm all (2)', tone: 'primary' }] });
    expect(node.className).toBe('target-card target-card-bare');
    expect(node.querySelector('.target-card-text')).toBeNull();
    node.querySelector<HTMLButtonElement>('button')!.click();
    expect(act).toHaveBeenCalledWith('confirm-all:p-1,p-2', 'confirm-all');
  });
});

describe('a decided card as one quiet line (SDK 1.143, req-848)', () => {
  it('draws the icon and the title only: no surface, no text, no buttons', () => {
    const node = proposalNode(targets(), { id: 'p-1', kind: 'card', line: true, icon: 'check', title: 'Allowed: read concepts/chestnut.md, for this conversation', text: '', actions: [] });
    expect(node.className).toBe('target-card-decided');
    expect(node.dataset['icon']).toBe('check');
    expect(node.textContent).toBe('Allowed: read concepts/chestnut.md, for this conversation');
    expect(node.querySelectorAll('svg')).toHaveLength(1);
    expect(node.querySelector('button')).toBeNull();
  });

  it('a declined one keeps its own icon', () => {
    expect(proposalNode(targets(), { id: 'p-1', kind: 'card', line: true, icon: 'x', title: 'Declined: read a.md, for this conversation', text: '', actions: [] }).dataset['icon']).toBe('x');
  });
});

describe('the changed blocks and the card that opens (SDK 1.146, req-850)', () => {
  const card: ConversationCard = {
    id: 'p-7',
    kind: 'card',
    title: 'Add to concept · chestnut.md',
    text: 'Payments now arrive through an event hook.',
    tag: 'Changes a decision',
    trackedBlocks: [
      { heading: 'Decisions', rows: [{ parts: [{ text: 'Rent by transfer.' }], context: true }, { parts: [{ text: 'by ' }, { text: 'polling', change: 'del' }, { text: 'a hook', change: 'ins' }] }] },
      { heading: 'Acceptance', gap: '… 84 unchanged lines …', rows: [{ parts: [{ text: 'within ' }, { text: '1 minute', change: 'ins' }] }] },
    ],
    note: '2 places in 2 sections',
    open: 'Open chestnut.md at the first change',
    actions: [
      { id: 'confirm', label: 'Confirm', tone: 'primary' },
      { id: 'dismiss', label: 'Dismiss', tone: 'quiet' },
    ],
  };

  it('draws each block under its heading, the gap between them and the context in its own class', () => {
    const node = proposalNode(targets(), card);
    const box = node.querySelector('.target-card-blocks')!;
    expect([...box.children].map((child) => child.className)).toEqual([
      'target-card-section',
      'target-card-tracked-row target-card-context',
      'target-card-tracked-row',
      'target-card-gap',
      'target-card-section',
      'target-card-tracked-row',
    ]);
    expect(box.querySelector('.target-card-gap')!.textContent).toBe('… 84 unchanged lines …');
    expect(box.querySelector('del')!.textContent).toBe('polling');
    expect(isRichCard(card)).toBe(true);
  });

  it('a click on the body opens through openLine; a click on a button only decides', () => {
    const act = vi.fn(() => Promise.resolve());
    const openLine = vi.fn(() => Promise.resolve());
    const node = proposalNode({ busy: () => false, act, openLine }, card);
    expect(node.getAttribute('aria-label')).toBe('Open chestnut.md at the first change');
    node.querySelector<HTMLElement>('.target-card-text')!.click();
    expect(openLine).toHaveBeenCalledWith('p-7');
    node.querySelector<HTMLButtonElement>('.target-card-btn.primary')!.click();
    expect(act).toHaveBeenCalledWith('p-7', 'confirm');
    expect(openLine).toHaveBeenCalledTimes(1);
  });

  it('a decided line with an open opens too; one without stays inert', () => {
    const openLine = vi.fn(() => Promise.resolve());
    const line = proposalNode({ busy: () => false, act: vi.fn(() => Promise.resolve()), openLine }, { id: 'p-7', kind: 'card', line: true, icon: 'check', title: 'Added to concept · chestnut.md', text: '', actions: [], open: 'Open chestnut.md at the first change' });
    line.click();
    expect(openLine).toHaveBeenCalledWith('p-7');
    expect(proposalNode(targets(), { id: 'p-1', kind: 'card', line: true, title: 'x', text: '', actions: [] }).getAttribute('role')).toBeNull();
  });
});

describe('a replaced card and the button that shows another card (SDK 1.146, req-850)', () => {
  it("the line keeps its link; the link scrolls to the new card and decides nothing", () => {
    const act = vi.fn(() => Promise.resolve());
    const thread = document.createElement('div');
    thread.className = 'target-thread';
    const line = proposalNode({ busy: () => false, act }, { id: 'p-1', kind: 'card', line: true, icon: 'refresh-cw', title: 'Replaced: Add to concept · chestnut.md', text: '', actions: [{ id: 'show-new', label: 'Show the new card', tone: 'link', reveal: 'p-2' }] });
    const fresh = proposalNode({ busy: () => false, act }, { id: 'p-2', kind: 'card', title: 'Add to concept · chestnut.md', text: 'Why.', actions: [] });
    const scrolled = vi.fn();
    fresh.scrollIntoView = scrolled;
    thread.append(line, fresh);
    document.body.appendChild(thread);
    const link = line.querySelector<HTMLButtonElement>('.target-card-btn.link')!;
    expect(link.textContent).toBe('Show the new card');
    link.click();
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(fresh);
    expect(act).not.toHaveBeenCalled();
    thread.remove();
  });
});
