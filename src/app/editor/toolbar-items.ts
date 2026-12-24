// i18n: catalog
import type { CalloutKind } from '../../../shared/markdown/callouts';
import type { ToolbarButtonContrib } from '../../../shared/plugin-api/renderer';
import type { ToolbarAction } from '@markdown-surface/toolbar-commands';
import type { IconName } from '../icons/icon';
import type { ToolbarPriority, ToolbarSlot } from './toolbar-overflow';

/**
 * The formatting toolbar's buttons (req-468, board *Editor toolbar*), in bar
 * order: marks · paragraph · insert. Each carries its priority (C first to
 * go, then B, A last) and its fixed width, so the
 * overflow is pure arithmetic (`toolbar-overflow.ts`).
 */
export type StripKind = 'action' | 'paragraph' | 'colour' | 'table' | 'plugin';

export interface StripItem extends ToolbarSlot {
  readonly kind: StripKind;
  /** Catalog key of the name (title, aria-label, the … row). */
  readonly labelKey: string;
  readonly icon: IconName;
  readonly action?: ToolbarAction;
  /** A plugin's bar button (SDK 1.22); its title is already the plugin's text. */
  readonly plugin?: ToolbarButtonContrib;
}

/** An icon button's width (`--icon-btn` of `styles.css`: 24 until req-727, 28 since) and the paragraph picker's fixed width. */
export const ICON_WIDTH = 28;
export const PARAGRAPH_WIDTH = 104;

function item(
  id: string,
  group: number,
  priority: ToolbarPriority,
  kind: StripKind,
  labelKey: string,
  icon: IconName,
  action?: ToolbarAction,
): StripItem {
  return { id, group, priority, kind, labelKey, icon, action, width: kind === 'paragraph' ? PARAGRAPH_WIDTH : ICON_WIDTH };
}

export const BASE_ITEMS: readonly StripItem[] = [
  item('bold', 0, 'A', 'action', 'editor.toolbar.bold', 'bold', { kind: 'wrap', marker: '**' }),
  item('italic', 0, 'A', 'action', 'editor.toolbar.italic', 'italic', { kind: 'wrap', marker: '*' }),
  item('strike', 0, 'B', 'action', 'editor.toolbar.strikethrough', 'strikethrough', { kind: 'wrap', marker: '~~' }),
  item('colour', 0, 'A', 'colour', 'editor.colour.label', 'baseline'),
  item('code', 0, 'B', 'action', 'editor.toolbar.inline_code', 'code', { kind: 'wrap', marker: '`' }),
  item('paragraph', 1, 'A', 'paragraph', 'editor.toolbar.paragraph', 'pilcrow'),
  item('bullet', 1, 'A', 'action', 'editor.toolbar.bullet_list', 'list', { kind: 'list', style: 'bullet' }),
  item('ordered', 1, 'A', 'action', 'editor.toolbar.numbered_list', 'list-ordered', { kind: 'list', style: 'ordered' }),
  item('quote', 1, 'B', 'action', 'editor.toolbar.blockquote', 'quote', { kind: 'quote' }),
  item('link', 2, 'B', 'action', 'editor.toolbar.link', 'link', { kind: 'link' }),
  item('table', 2, 'C', 'table', 'editor.toolbar.table', 'table'),
];

/** A plugin's bar button joins the insert group as C (board note). */
export function pluginItem(button: ToolbarButtonContrib, index: number): StripItem {
  return {
    id: `plugin-${index}`,
    group: 2,
    priority: 'C',
    kind: 'plugin',
    labelKey: '',
    icon: button.icon as IconName,
    plugin: button,
    width: ICON_WIDTH,
  };
}

/** The paragraph picker's rows: body text and the three headings the label can name. */
export const PARAGRAPH_ROWS: readonly { readonly labelKey: string; readonly level: 0 | 1 | 2 | 3 }[] = [
  { labelKey: 'editor.toolbar.body_text', level: 0 },
  { labelKey: 'editor.toolbar.heading_1', level: 1 },
  { labelKey: 'editor.toolbar.heading_2', level: 2 },
  { labelKey: 'editor.toolbar.heading_3', level: 3 },
];

/** The callout rows under the paragraph picker: GitHub's five kinds with their marker glyphs. */
export const CALLOUT_ROWS: readonly { readonly variant: CalloutKind; readonly labelKey: string; readonly glyph: string }[] = [
  { variant: 'note', labelKey: 'editor.toolbar.callout_note', glyph: '📝' },
  { variant: 'tip', labelKey: 'editor.toolbar.callout_tip', glyph: '💡' },
  { variant: 'important', labelKey: 'editor.toolbar.callout_important', glyph: '❗' },
  { variant: 'warning', labelKey: 'editor.toolbar.callout_warning', glyph: '⚠️' },
  { variant: 'caution', labelKey: 'editor.toolbar.callout_caution', glyph: '🔴' },
];

/** One row of the … menu's *Document* group, already translated by the host (the editor). */
export interface ToolbarDocumentRow {
  readonly label: string;
  readonly icon: IconName | null;
  /** The shortcut hint, `''` for none. */
  readonly key: string;
  /** Set for a checkable row (*Line numbers*). */
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly run: () => void;
}

/** A static row of the … menu or one of its sub-menus: an action, a sub-menu, or *Clear formatting*. */
export interface MenuRow {
  readonly labelKey: string;
  readonly icon: IconName | null;
  readonly action?: ToolbarAction;
  readonly sub?: 'format' | 'insert';
  readonly erase?: true;
  /** The shortcut: a catalog key (a plain key cap) or a command whose binding is shown. */
  readonly keyKey?: string;
  readonly keyCommand?: string;
}

/** *Formatting*'s rare commands, after whatever overflowed (board order). */
export const RARE_ROWS: readonly MenuRow[] = [
  { labelKey: 'editor.menu.clear', icon: 'eraser', erase: true, keyCommand: 'editor.clearFormatting' },
  { labelKey: 'editor.toolbar.code_block', icon: 'code-xml', action: { kind: 'fence' } },
  { labelKey: 'editor.toolbar.horizontal_rule', icon: 'minus', action: { kind: 'divider' } },
  { labelKey: 'editor.toolbar.indent_less', icon: 'indent-decrease', action: { kind: 'indent', dir: 'less' }, keyKey: 'editor.toolbar.indent_less_key' },
  { labelKey: 'editor.toolbar.indent_more', icon: 'indent-increase', action: { kind: 'indent', dir: 'more' }, keyKey: 'editor.toolbar.indent_more_key' },
  { labelKey: 'editor.toolbar.task_list', icon: 'check-square', action: { kind: 'list', style: 'task' } },
  { labelKey: 'editor.toolbar.more_formats', icon: null, sub: 'format' },
  { labelKey: 'editor.toolbar.insert', icon: null, sub: 'insert' },
];

export const FORMAT_ROWS: readonly MenuRow[] = [
  { labelKey: 'editor.toolbar.highlight', icon: 'highlighter', action: { kind: 'highlight' } },
  { labelKey: 'editor.toolbar.superscript', icon: 'superscript', action: { kind: 'superscript' } },
  { labelKey: 'editor.toolbar.subscript', icon: 'subscript', action: { kind: 'subscript' } },
];

/** *Insert*'s text rows, after *Image…*, the plugins' rows and *Emoji…*. */
export const INSERT_ROWS: readonly MenuRow[] = [
  { labelKey: 'editor.toolbar.footnote', icon: 'asterisk', action: { kind: 'footnote' } },
  { labelKey: 'editor.toolbar.math_inline', icon: 'sigma', action: { kind: 'mathInline' } },
  { labelKey: 'editor.toolbar.math_block', icon: null, action: { kind: 'mathBlock' } },
];
