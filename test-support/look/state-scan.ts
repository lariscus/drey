/**
 * The reader of the states guard (req-731): which
 * interactive selectors of a stylesheet have their hover, pressed and focus look. A selector is a control when a rule
 * for it paints a hover, or sets `cursor: pointer`. Its key is the selector with the state pseudo-classes and the
 * `:not(:disabled)` guards taken out, so `.row:hover:not(:disabled)` and `.row:active` meet at `.row`.
 * A control is missing
 *  - hover   when no rule of its key has `:hover`;
 *  - pressed when no rule of its key has `:active` (a text field is never asked for one);
 *  - focus   when a rule of its key takes the outline away (`outline: none` or `0`) and no rule of the key has
 *            `:focus-visible`, `:focus` or `:focus-within` (the app's one ring is global; a field that drops it must
 *            draw its own look). A field is asked for the focus look whether or not it drops the ring.
 * A line carrying `/* guard: ... *\/` is not read. No Angular, no DOM: the spec runs under Node.
 */

export interface ControlStates {
  readonly key: string;
  readonly line: number;
  readonly field: boolean;
  readonly missingHover: boolean;
  readonly missingPressed: boolean;
  readonly missingFocus: boolean;
}

export interface StateCounts {
  readonly controls: number;
  readonly hover: number;
  readonly pressed: number;
  readonly focus: number;
}

interface Rule {
  readonly selector: string;
  readonly body: string;
  readonly line: number;
}

const STATE_PSEUDO = /:(?:hover|active|focus-visible|focus-within|focus)(?![\w-])/g;
const GUARD_NOT = /:not\(\s*(?::disabled|\[disabled\]|\.disabled|\[aria-disabled(?:=['"]?true['"]?)?\]|:disabled)\s*\)/g;
const FIELD = /(?:^|[\s>+~,(])(?:input|textarea|select)(?![\w-])|\.(?:field|input|select|textarea)(?![\w-])|\[type=/;

function stripComments(text: string): string {
  const out: string[] = [];
  let index = 0;
  while (index < text.length) {
    if (text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2);
      const stop = end < 0 ? text.length : end + 2;
      const piece = text.slice(index, stop);
      const guarded = /guard:/.test(piece);
      // keep the line count; a guard comment stays so the rule it sits in can be skipped
      out.push(guarded ? piece.replace(/[^\n]/g, 'G') : piece.replace(/[^\n]/g, ' '));
      index = stop;
    } else {
      out.push(text[index] ?? '');
      index += 1;
    }
  }
  return out.join('');
}

/** The leaf rules of a stylesheet, at-rules unwrapped (their blocks are walked, their preludes are not rules). */
export function rulesOf(css: string): Rule[] {
  const text = stripComments(css.replace(/\r\n/g, '\n'));
  const rules: Rule[] = [];
  const stack: Array<{ prelude: string; start: number; line: number; hasChild: boolean; bodyStart: number }> = [];
  let last = 0;
  let line = 1;
  let lineAtLast = 1;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '\n') {
      line += 1;
    } else if (ch === '{') {
      const prelude = text.slice(last, index);
      const lead = prelude.length - prelude.trimStart().length;
      const startLine = lineAtLast + (prelude.slice(0, lead).match(/\n/g)?.length ?? 0);
      const parent = stack[stack.length - 1];
      if (parent) {
        parent.hasChild = true;
      }
      stack.push({ prelude: prelude.trim(), start: last, line: startLine, hasChild: false, bodyStart: index + 1 });
      last = index + 1;
      lineAtLast = line;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && !top.hasChild && !top.prelude.startsWith('@')) {
        rules.push({ selector: top.prelude, body: text.slice(top.bodyStart, index), line: top.line });
      }
      last = index + 1;
      lineAtLast = line;
    } else if (ch === ';' && stack.length === 0) {
      last = index + 1;
      lineAtLast = line;
    }
  }
  return rules;
}

function splitSelectors(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const ch = selector[index];
    if (ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === ']') {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      parts.push(selector.slice(from, index));
      from = index + 1;
    }
  }
  parts.push(selector.slice(from));
  return parts.map((part) => part.trim().replace(/\s+/g, ' ')).filter((part) => part.length > 0);
}

/** The rule's subject: no state pseudo-class, no disabled guard. `:where(.settings-ui) button.x` stays as written. */
export function keyOf(part: string): string {
  return part.replace(GUARD_NOT, '').replace(STATE_PSEUDO, '').replace(/\s+/g, ' ').trim();
}

/** `.row:hover .act` shows a child while the parent is hovered: not a state of `.act`'s own, and not read. */
function statePseudoBeforeLast(part: string): boolean {
  let depth = 0;
  let lastBreak = -1;
  for (let index = 0; index < part.length; index += 1) {
    const ch = part[index];
    if (ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === ')' || ch === ']') {
      depth -= 1;
    } else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) {
      lastBreak = index;
    }
  }
  return lastBreak >= 0 && /:(?:hover|active|focus-visible|focus-within|focus)(?![\w-])/.test(part.slice(0, lastBreak).replace(/:where\([^)]*\)/g, ''));
}

function statesOf(part: string): { hover: boolean; active: boolean; focus: boolean } {
  return {
    hover: /:hover(?![\w-])/.test(part),
    active: /:active(?![\w-])/.test(part),
    focus: /:focus(?:-visible|-within)?(?![\w-])/.test(part),
  };
}

/** True when the key's subject is a thing the pointer can use: a state, a pointer cursor; not a pseudo-element or a bare tag. */
function isPseudoElement(key: string): boolean {
  return /::|:(?:before|after)(?![\w-])/.test(key);
}

export function controlsOf(css: string): ControlStates[] {
  const lines = css.replace(/\r\n/g, '\n').split('\n');
  const guarded = (line: number): boolean => /guard:/.test(lines[line - 1] ?? '');
  const byKey = new Map<
    string,
    { line: number; hover: boolean; active: boolean; focus: boolean; control: boolean; dropsRing: boolean; field: boolean }
  >();
  for (const rule of rulesOf(css)) {
    if (guarded(rule.line) || /G{5}/.test(rule.body)) {
      continue;
    }
    const pointer = /cursor:\s*pointer/.test(rule.body);
    const dropsRing = /outline(?:-style)?:\s*(?:none|0)\s*(?:;|$|!)/.test(rule.body);
    for (const part of splitSelectors(rule.selector)) {
      const key = keyOf(part);
      if (key === '' || isPseudoElement(key) || key.startsWith('@') || /(^|[ >+~])(?:html|body|\*)$/.test(key) || key === ':root') {
        continue;
      }
      if (statePseudoBeforeLast(part)) {
        continue;
      }
      const state = statesOf(part);
      const entry = byKey.get(key) ?? {
        line: rule.line,
        hover: false,
        active: false,
        focus: false,
        control: false,
        dropsRing: false,
        field: FIELD.test(key),
      };
      entry.hover ||= state.hover;
      entry.active ||= state.active;
      entry.focus ||= state.focus;
      entry.control ||= state.hover || state.active || pointer;
      entry.dropsRing ||= dropsRing;
      byKey.set(key, entry);
    }
  }
  const out: ControlStates[] = [];
  for (const [key, entry] of byKey) {
    if (!entry.control) {
      continue;
    }
    out.push({
      key,
      line: entry.line,
      field: entry.field,
      missingHover: !entry.hover,
      missingPressed: !entry.field && !entry.active,
      missingFocus: !entry.focus && (entry.field || entry.dropsRing),
    });
  }
  return out;
}

export function countStates(css: string): StateCounts {
  const controls = controlsOf(css);
  return {
    controls: controls.length,
    hover: controls.filter((control) => control.missingHover).length,
    pressed: controls.filter((control) => control.missingPressed).length,
    focus: controls.filter((control) => control.missingFocus).length,
  };
}
