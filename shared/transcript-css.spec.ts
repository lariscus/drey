/**
 * The transcript's actions (req-736, owner 2026-12-06): the buttons of every message rest invisible and
 * cannot be clicked there, they fade in the motion tokens under the pointer over the message and on keyboard focus inside
 * it, and nothing marks the last answer out. The chat look's column starts 8 px from the panel's left edge. Reads the
 * stylesheets from disk, in the manner of the tickets plugin's transcript-css.spec.ts; a base stylesheet is read from
 * here and not beside it because the Angular suite has no file access. Lives under `shared/` for the Node runner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');
const base = sheet('src/app/transcript/transcript.css');
const chat = sheet('src/app/transcript/transcript-chat.css');

/** The rules of a stylesheet with its comments blanked: each selector with its declarations. */
function rules(css: string): { readonly selector: string; readonly body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! });
  }
  return out;
}

/** The declarations of the last rule whose selector is exactly `selector`: the cascade's. */
function rule(selector: string, css: string): string {
  const found = rules(css).filter((entry) => entry.selector === selector);
  return found.at(-1)?.body ?? '';
}

const declaration = (property: string, body: string): string | undefined => new RegExp(`(?:^|\\s)${property}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

describe('a chat keeps a readable width and stands in the middle of its panel (req-761)', () => {
  const app = sheet('src/styles.css');
  const composer = sheet('src/app/conversation/host/conversation-host.css');
  const PAD = 'calc((100% - var(--chat-column-max)) / 2';

  it('has one cap, a custom property on the root', () => {
    expect(app).toMatch(/:root \{\s*--chat-column-max: 880px;/);
  });

  it("caps the chat column on that property and centres it; the generic column keeps its own", () => {
    const columns = rules(chat).filter((entry) => entry.selector === '.tx-chat .tx-column').map((entry) => entry.body);
    expect(columns.some((body) => declaration('max-width', body) === 'var(--chat-column-max)' && declaration('margin-inline', body) === 'auto')).toBe(true);
    expect(columns.some((body) => /max-width:\s*none/.test(body))).toBe(false);
  });

  it("grows the column's side padding past the cap, the scrollbar held back on the right, never below today's 8 / 16 px", () => {
    const padding = declaration('padding', rule('.tx-chat .tx', chat)) ?? '';
    expect(padding.startsWith('var(--space-2) max(var(--space-4), ' + PAD + ' - var(--scrollbar-w)))')).toBe(true);
    expect(padding.endsWith('max(var(--space-2), ' + PAD + '))')).toBe(true);
    expect(declaration('scrollbar-gutter', rule('.tx-chat .tx', chat))).toBe('stable');
  });

  it("gives the composer the same cap, as side padding that never goes below today's 12 px", () => {
    const padding = declaration('padding', rule('.assistant-composer', composer)) ?? '';
    expect(padding).toContain('max(var(--space-3), ' + PAD + '))');
  });
});

describe("a message's buttons come on hover only (req-736)", () => {
  it('rest invisible, and cannot be clicked there', () => {
    const rest = rule('.tx-actions', base);
    expect(declaration('opacity', rest)).toBe('0');
    expect(declaration('pointer-events', rest)).toBe('none');
  });

  it('fade in the motion tokens: the menu duration and the ease-out curve, no literal time', () => {
    expect(declaration('transition', rule('.tx-actions', base))).toBe('opacity var(--dur-menu) var(--ease-out)');
    const tokens = sheet('src/styles.css');
    expect(tokens).toMatch(/--dur-menu:\s*140ms;/);
    expect(tokens).toMatch(/--ease-out:\s*cubic-bezier\([^)]+\);/);
    // No rule on a row of actions still writes the old literal fade.
    expect([...rules(base), ...rules(chat)].filter((entry) => entry.selector.includes('tx-actions') && /transition:[^;]*\d/.test(entry.body))).toEqual([]);
  });

  it('come back under the pointer over the message, on keyboard focus inside it and while a card it opened is up', () => {
    const shown = rules(base).filter((entry) => entry.selector.includes('tx-actions') && declaration('opacity', entry.body) === '1');
    expect(shown.map((entry) => entry.selector)).toEqual(['.tx-you:hover .tx-actions, .tx-answer:hover .tx-actions, .tx-actions:focus-within, .tx-actions:has([aria-expanded=\'true\'])']);
    expect(shown[0] && declaration('pointer-events', shown[0].body)).toBe('auto');
  });

  it('mark no answer out: the last one rests like the others, and the tail of a row has no visibility of its own', () => {
    expect(chat).not.toMatch(/:not\(:has\(~ \.tx-answer\)\)/);
    // In the chat look no rule gives a row of actions or a usage line an opacity, a visibility or a transition of its own:
    // the row's tail rides its fade.
    const own = rules(chat).filter((entry) => /tx-actions|tx-meta/.test(entry.selector) && /opacity|visibility|transition|pointer-events/.test(entry.body));
    expect(own).toEqual([]);
    expect(declaration('color', rule('.tx-chat .tx-actions > .tx-meta', chat))).toBe('var(--text-7)');
    expect(rule('.tx-chat .tx-actions > .tx-meta', chat).trim()).toBe('color: var(--text-7);');
  });

  it('are instant under reduced motion', () => {
    expect(base).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.tx-actions,\s*\.tx-codeblock-copy \{\s*transition: none;/);
    expect(sheet('src/styles.css')).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transition-duration: 0\.01ms !important/);
  });

  it('change nothing else of a message under the pointer', () => {
    // Every rule of the chat look that hovers an answer or its text touches the row of actions only.
    const hover = rules(chat).filter((entry) => /\.tx-answer|\.tx-reply/.test(entry.selector) && /:hover/.test(entry.selector));
    expect(hover.map((entry) => entry.selector)).toEqual([]);
  });

  it("start the chat look's column close to the panel's left edge: 8 px, where it was 16", () => {
    expect(declaration('padding', rule('.tx-chat .tx', chat))).toBe(
      'var(--space-2) max(var(--space-4), calc((100% - var(--chat-column-max)) / 2 - var(--scrollbar-w))) var(--space-4) max(var(--space-2), calc((100% - var(--chat-column-max)) / 2))',
    );
    // The answer has no indent of its own, under an avatar or otherwise: its text starts where the column starts.
    expect(declaration('padding', rule('.tx-chat .tx-answer', chat))).toBeUndefined();
    expect(declaration('margin', rule('.tx-chat .tx-answer', chat))).toBe('0');
  });
});

describe('the time column is gone; a message shows its clock in the line under it (req-809)', () => {
  it('leaves no strip, no rule and no node of the timeline in the chat look', () => {
    expect(rules(chat).filter((entry) => /tx-timeline|data-tx-time/.test(entry.selector))).toEqual([]);
    // Nothing sets the entries off for a strip they no longer have.
    const offsets = rules(chat).filter((entry) => entry.selector.includes('tx-column') && /margin-inline-start|margin-left/.test(`${entry.selector} ${entry.body}`));
    expect(offsets.map((entry) => entry.selector)).toEqual([]);
  });

  it("gives the message's clock figures that stand still, and no visibility of its own: it rides its row's", () => {
    const clock = rule('.tx-actions > .tx-time', base);
    expect(declaration('font-variant-numeric', clock)).toBe('tabular-nums');
    expect(declaration('font-size', clock)).toBe('var(--tx-s)');
    // In the chat look no rule gives the clock an opacity, a visibility or a transition (req-736, above).
    expect(rules(chat).filter((entry) => /tx-time/.test(entry.selector) && /opacity|visibility|transition|pointer-events/.test(entry.body))).toEqual([]);
  });

  it('keeps the live mark of a thought that is still being written in its fold head, and only there (req-785)', () => {
    const mark = '.tx-chat .tx-think.tx-live > summary::before';
    const bodies = rules(chat).filter((entry) => entry.selector === mark).map((entry) => entry.body);
    // The mark itself, and under reduced motion the one rule that stills it.
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toContain('led-glow');
    expect(bodies[1]?.trim()).toBe('animation: none;');
    // req-848: the one other light is the running turn's line, which the thought's fold now sits inside.
    expect(rules(chat).filter((entry) => /led-glow/.test(entry.body) && entry.selector !== mark).map((entry) => entry.selector)).toEqual(['.tx-chat .tx-turn-led']);
  });
});

describe("a step's line wraps inside the column (D-173, owner 2026-12-08)", () => {
  const cutOrRunsOut = (body: string): boolean => /white-space:\s*nowrap|text-overflow:\s*ellipsis|flex:\s*none/.test(body);

  it('lets a tool row grow to more lines: it wraps and has no fixed height', () => {
    for (const [selector, css] of [['.tx-step', base], ['.tx-chat .tx-step', chat]] as const) {
      const bodies = rules(css).filter((entry) => entry.selector === selector).map((entry) => entry.body);
      expect(bodies.some((body) => /(?:^|\s)height:\s*\d/.test(body))).toBe(false);
    }
    expect(declaration('flex-wrap', rule('.tx-step', base))).toBe('wrap');
  });

  it("wraps a step's target, its outcome, a sentence row's words and a set-up line, never cuts them or lets them run out", () => {
    const watched = [
      ['.tx-target', base],
      ['.tx-outcome', base],
      ['.tx-setup', base],
      ['.tx-chat .tx-setup', chat],
      ['.tx-chat .tx-target, .tx-chat .tx-changes', chat],
      ['.tx-chat .tx-step .tx-target', chat],
      ['.tx-chat .tx-step .tx-outcome', chat],
      ['.tx-chat .tx-step:not(:has(.tx-target)) > .tx-tool', chat],
    ] as const;
    for (const [selector, css] of watched) {
      const bodies = rules(css).filter((entry) => entry.selector === selector).map((entry) => entry.body);
      expect(bodies.length, selector).toBeGreaterThan(0);
      expect(bodies.some(cutOrRunsOut), selector).toBe(false);
    }
    for (const selector of ['.tx-target', '.tx-outcome', '.tx-setup']) {
      expect(declaration('overflow-wrap', rule(selector, base)), selector).toBe('anywhere');
    }
    expect(declaration('overflow-wrap', rule('.tx-chat .tx-step .tx-outcome', chat))).toBe('anywhere');
    expect(declaration('overflow-wrap', rule('.tx-chat .tx-step:not(:has(.tx-target)) > .tx-tool', chat))).toBe('anywhere');
  });

  it("keeps a fold's folded head one line: its tail is cut, not wrapped", () => {
    const tail = rule('.tx-think-preview, .tx-group-last', base);
    expect(declaration('white-space', tail)).toBe('nowrap');
    expect(declaration('text-overflow', tail)).toBe('ellipsis');
  });
});

/** D-53: no tool of the composer's row hides until the pointer is on it. */
describe("the composer's tool row is static (D-53)", () => {
  it("in the base host's sheet", () => {
    const hiding = rules(sheet('src/app/conversation/host/conversation-host.css')).filter((entry) => entry.selector.includes('.assistant-composer') && /opacity:\s*0\s*(;|$)/.test(entry.body));
    expect(hiding.map((entry) => entry.selector)).toEqual([]);
  });
});
