// i18n: catalog
/**
 * Task metadata as a badge in Live Preview (req-472): on a task line the
 * `📅 YYYY-MM-DD` token and the priority glyph are drawn as the badge Find's
 * task rows draw — the icon set's calendar or arrow, a short English date
 * (`Nov 25`, *Today*, overdue in the deleted-status ink), the priority's
 * name. The raw tokens come back while the caret is on the line; Source mode
 * (and a code tab) stays raw, the reading view never reveals. The file is not
 * touched: the badge is a replace decoration over the Obsidian-Tasks tokens.
 * A click on a badge opens its picker, like a click on the raw token.
 *
 * Built from the HOST's CodeMirror modules (`api.editor.cm`, ADR-0044 rule 1);
 * the @codemirror imports below are type-only.
 */
import type { EditorState, Range } from '@codemirror/state';
import type { Decoration, DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { type TaskPriority, dueState, glyphOfPriority, isTaskLine, taskLineTokens, todayIso } from '../shared/tasks.js';
import { anchorOf, applyTokenAt, inFence, inFrontmatter, openDuePicker, openPriorityPicker } from './task-meta.js';
import { dayChanged } from './day-redraw.js';

/** What a badge shows; two badges with equal specs draw the same DOM. */
export interface BadgeSpec {
  readonly kind: 'due' | 'priority';
  /** The ISO date or the priority name. */
  readonly value: string;
  /** `overdue` / `today` / `future` for a date, `''` for a priority. */
  readonly state: string;
  readonly text: string;
  readonly label: string;
}

type AttributesFacet = typeof EditorView.editorAttributes;

/** The classes the surface's extensions put on the editor (`cm-source`, `cm-code`, `cm-view`). */
export function surfaceClasses(state: EditorState, facet: AttributesFacet): string {
  return state
    .facet(facet)
    .map((attrs) => (typeof attrs === 'function' ? '' : (attrs['class'] ?? '')))
    .join(' ');
}

/** True on a surface that shows the raw Markdown: Source mode or a code tab. */
export function isRawSurface(state: EditorState, facet: AttributesFacet): boolean {
  return /(^|\s)cm-(source|code)(\s|$)/.test(surfaceClasses(state, facet));
}

/** True in the reading view, which never reveals the raw tokens. */
function isReadingView(state: EditorState, facet: AttributesFacet): boolean {
  return /(^|\s)cm-view(\s|$)/.test(surfaceClasses(state, facet));
}

/** `Nov 25`; the year joins when it is not the current one (Find's date, `find-mode.ts`). */
export function shortDue(due: string, locale: string, now = new Date()): string {
  const [y, m, d] = due.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(y === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(new Date(y, m - 1, d));
}

/** The badges' specs for one line's tokens. */
export function badgeSpecs(api: DreyPluginApi, line: string, today = todayIso()): { from: number; to: number; spec: BadgeSpec }[] {
  const t = api.i18n.t;
  return taskLineTokens(line).map((span) => {
    if (span.kind === 'due') {
      const state = dueState(span.value, today);
      return {
        from: span.from,
        to: span.to,
        spec: {
          kind: 'due',
          value: span.value,
          state,
          text: state === 'today' ? t('tasks.find.due.today') : shortDue(span.value, api.i18n.locale),
          label: t('tasks.find.task.change_due', { due: span.value }),
        },
      };
    }
    const name = api.i18n.lookup(`tasks.find.priority.${span.value}`);
    return {
      from: span.from,
      to: span.to,
      spec: { kind: 'priority', value: span.value, state: '', text: name, label: t('tasks.find.task.change_priority', { priority: name }) },
    };
  });
}

/** The editor extension; registered for every surface, quiet where the Markdown is raw. */
export function taskBadgeExtension(api: DreyPluginApi): unknown {
  const cm = api.editor.cm;
  const { Decoration: Deco, ViewPlugin, WidgetType, EditorView: View } = cm.view;
  const attributes = View.editorAttributes;

  class BadgeWidget extends WidgetType {
    constructor(readonly spec: BadgeSpec) {
      super();
    }

    override eq(other: BadgeWidget): boolean {
      const a = this.spec;
      const b = other.spec;
      return a.kind === b.kind && a.value === b.value && a.state === b.state && a.text === b.text;
    }

    toDOM(view: EditorView): HTMLElement {
      const badge = document.createElement('span');
      badge.className = `task-badge ${this.spec.kind}${this.spec.state === '' ? '' : ` ${this.spec.state}`}`;
      badge.title = this.spec.label;
      badge.setAttribute('aria-label', this.spec.label);
      const icon =
        this.spec.kind === 'due' ? 'calendar' : this.spec.value === 'low' ? 'arrow-down' : 'arrow-up';
      badge.appendChild(api.ui.icon(icon));
      const text = document.createElement('span');
      text.textContent = this.spec.text;
      badge.appendChild(text);
      badge.addEventListener('mousedown', (event) => {
        event.preventDefault();
        if (view.state.readOnly) {
          return;
        }
        const pos = view.posAtDOM(badge);
        const line = view.state.doc.lineAt(pos);
        const span = taskLineTokens(line.text).find((s) => line.from + s.from === pos);
        if (span === undefined) {
          return;
        }
        const from = line.from + span.from;
        const to = line.from + span.to;
        const rect = badge.getBoundingClientRect();
        const anchor = anchorOf({ left: rect.left, top: rect.top, bottom: rect.bottom });
        if (span.kind === 'due') {
          openDuePicker(anchor, span.value, (value) => applyTokenAt(view, from, to, value === null ? null : `📅 ${value}`));
        } else {
          openPriorityPicker(anchor, (value: TaskPriority | null) =>
            applyTokenAt(view, from, to, value === null ? null : glyphOfPriority(value)),
          );
        }
      });
      return badge;
    }

    override ignoreEvent(): boolean {
      return true;
    }
  }

  const build = (view: EditorView): DecorationSet => {
    const state = view.state;
    if (isRawSurface(state, attributes)) {
      return Deco.none;
    }
    const reveal = !isReadingView(state, attributes) && view.hasFocus;
    const today = todayIso();
    const ranges: Range<Decoration>[] = [];
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to; ) {
        const line = state.doc.lineAt(pos);
        pos = line.to + 1;
        if (!isTaskLine(line.text) || inFrontmatter(state, line.number) || inFence(state, line.number)) {
          continue;
        }
        if (reveal && state.selection.ranges.some((r) => r.from <= line.to && r.to >= line.from)) {
          continue;
        }
        for (const badge of badgeSpecs(api, line.text, today)) {
          ranges.push(Deco.replace({ widget: new BadgeWidget(badge.spec) }).range(line.from + badge.from, line.from + badge.to));
        }
      }
    }
    return Deco.set(ranges, true);
  };

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = build(view);
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.focusChanged ||
          update.transactions.some((tr) => tr.effects.some((effect) => effect.is(dayChanged(api.editor.cm)))) ||
          update.startState.facet(attributes) !== update.state.facet(attributes)
        ) {
          this.decorations = build(update.view);
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
