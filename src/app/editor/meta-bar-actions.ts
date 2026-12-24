import type { MetaBarItem } from '../../../shared/plugin-api/renderer';
import { isIconName, type IconName } from '../icons/icon';

/**
 * req-679: the meta bar's actions, drawn at the bar's right end before the view switch and ⋯ — icon-only
 * (`.icon-btn`, the label as `title` + `aria-label`), the one primary action with the accent. An
 * item whose button names no icon of the host's set keeps a text button there. The items' text stays where it
 * was, after the path ({@link metaBarLinesOf}).
 */
export interface MetaBarAction {
  /** `item-<n>` — a stable `data-action` for tests. */
  readonly id: string;
  readonly label: string;
  readonly icon: IconName | null;
  readonly primary: boolean;
  /** SDK 1.116 (req-684): the action is drawn disabled, with this sentence as its tooltip; null = it can run. */
  readonly disabled: string | null;
  readonly run: () => void;
}

export interface MetaBarActionsInput {
  readonly items: readonly MetaBarItem[];
  readonly lookup: (key: string, params?: MetaBarItem['params']) => string;
}

/** The plugins' buttons in their order; the primary one ends up nearest the view switch. The base adds none (req-699). */
export function metaBarActionsOf(input: MetaBarActionsInput): readonly MetaBarAction[] {
  const out: MetaBarAction[] = [];
  input.items.forEach((item, n) => {
    const button = item.button;
    if (button !== undefined) {
      const icon = button.icon !== undefined && isIconName(button.icon) ? button.icon : null;
      const disabled = button.disabledKey === undefined ? null : input.lookup(button.disabledKey, item.params);
      out.push({ id: `item-${n}`, label: input.lookup(button.labelKey, item.params), icon, primary: button.primary === true && disabled === null, disabled, run: () => button.run() });
    }
    (item.extraButtons ?? []).forEach((extra, m) => {
      const extraIcon = extra.icon !== undefined && isIconName(extra.icon) ? extra.icon : null;
      out.push({ id: `item-${n}-${m + 1}`, label: input.lookup(extra.labelKey, item.params), icon: extraIcon, primary: false, disabled: null, run: () => extra.run() });
    });
  });
  return [...out.filter((a) => !a.primary), ...out.filter((a) => a.primary)];
}

/** The items that carry text: they stay after the path (or in the row under a pinned strip). */
export const metaBarLinesOf = (items: readonly MetaBarItem[]): readonly MetaBarItem[] => items.filter((item) => item.labelKey !== '');
