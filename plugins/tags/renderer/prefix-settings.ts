// i18n: catalog
import type { DreyPluginApi, TagPrefixStyle, TagRoleStyle } from '../../../shared/plugin-api/renderer';
import {
  DEFAULT_TAG_ROLES,
  normalizePrefixDescription,
  normalizeRolePrefix,
  normalizeTagRoles,
} from '../../../shared/tag-roles';
import { TAG_AUTO_PALETTE, normalizeTagPrefix, tagChipColors } from '../../../shared/tag-style';
import { readStoredRows, renamedPrefixRows, type PrefixRow } from '../shared/prefix-config';
import { el } from './el';

/**
 * Settings → Tags: the Tag roles card (req-595) and the Prefix
 * colors card (milestone 33). Roles are three fixed rows (meeting, person,
 * topic) under the `prefixRoles` key; free prefixes stay the
 * `prefixColors` rows. Every prefix carries an optional description. A
 * free row may not hold a role's prefix and a role may not take a prefix a
 * free row or another role holds; a stored free row that collides (from
 * before the roles) is shown marked until it is removed or changed —
 * the role wins everywhere tags are coloured. Saves on change.
 */

export interface PrefixCards {
  readonly roles: HTMLElement;
  readonly colors: HTMLElement;
  /** What the tag list colours its chips with. */
  styles(): { prefixes: readonly TagPrefixStyle[]; roles: readonly TagRoleStyle[] };
  /** A tag was renamed: the colour stored for its prefix goes along; rows that do not move are not stored. */
  followRename(from: string, to: string, keepOld: boolean): void;
  dispose(): void;
}

type MessageKey = Parameters<DreyPluginApi['i18n']['t']>[0];

const ROLE_NAME: Readonly<Record<TagRoleStyle['role'], MessageKey>> = {
  meeting: 'tags.settings.role.meeting',
  person: 'tags.settings.role.person',
  topic: 'tags.settings.role.topic',
};

/** The chip's pattern after the prefix: `#p/company/name`. */
const ROLE_PATTERN: Readonly<Record<TagRoleStyle['role'], MessageKey>> = {
  meeting: 'tags.settings.pattern.meeting',
  person: 'tags.settings.pattern.person',
  topic: 'tags.settings.pattern.topic',
};

export function mountPrefixCards(api: DreyPluginApi, onChange: () => void): PrefixCards {
  const t = (key: MessageKey, params?: Record<string, string | number>): string => api.i18n.t(key, params);
  let roles: TagRoleStyle[] = DEFAULT_TAG_ROLES.map((r) => ({ ...r }));
  let rows: PrefixRow[] = [];

  const roleName = (role: TagRoleStyle['role']): string => t(ROLE_NAME[role]);
  const roleHolding = (prefix: string, except?: TagRoleStyle): TagRoleStyle | undefined =>
    roles.find((r) => r !== except && r.prefix === prefix);

  const persist = async (): Promise<void> => {
    try {
      await api.settings.set('prefixRoles', roles);
      await api.settings.set('prefixColors', rows.filter((r) => r.prefix !== ''));
    } catch {
      onChange();
      await api.ui.showMessage(t('tags.settings.not_saved'), t('tags.settings.section.colors')); // the page keeps what he entered
      return;
    }
    onChange();
    await api.backend.invoke('colors-changed', {}).catch(() => undefined); // open notes take the colours when they are drawn next
  };
  const save = (): void => {
    void persist();
    render();
  };

  const chip = (prefix: string, color: string, description: string | undefined, pattern?: string): HTMLElement => {
    const node = el('span', 'tags-settings-chip', pattern === undefined ? `#${prefix}` : `#${prefix}/`);
    if (pattern !== undefined) {
      node.appendChild(el('i', 'tags-settings-pattern', pattern));
    }
    const { fg, bg } = tagChipColors(color);
    node.style.color = fg;
    node.style.backgroundColor = bg;
    if (description !== undefined) {
      node.title = description;
    }
    return node;
  };

  const colorControls = (target: { color: string }): HTMLElement[] => {
    const swatches = el('span', 'tags-settings-swatches');
    for (const color of TAG_AUTO_PALETTE) {
      const swatch = el('button', 'tags-settings-swatch');
      swatch.type = 'button';
      swatch.style.backgroundColor = color;
      swatch.title = color;
      swatch.setAttribute('aria-label', t('tags.settings.use_color', { color }));
      swatch.classList.toggle('on', color === target.color);
      swatch.addEventListener('click', () => {
        target.color = color;
        save();
      });
      swatches.appendChild(swatch);
    }
    // The drawn colour picker (req-471): the swatch previews, the commit persists.
    const custom = el('button', 'tags-settings-color');
    custom.type = 'button';
    custom.style.backgroundColor = target.color;
    custom.title = t('tags.settings.custom_color');
    custom.setAttribute('aria-label', t('tags.settings.custom_color'));
    custom.addEventListener('click', () => {
      const box = custom.getBoundingClientRect();
      api.ui.pickColor({
        anchor: { left: box.left, top: box.bottom, above: box.top },
        value: target.color,
        onInput: (hex) => {
          custom.style.backgroundColor = hex;
        },
        onCommit: (hex) => {
          target.color = hex;
          save();
        },
      });
    });
    return [swatches, custom];
  };

  const descriptionLine = (target: { description?: string }): HTMLElement => {
    const line = el('div', 'row tags-settings-desc');
    const label = el('span', 'tags-settings-desc-label', t('tags.settings.prefix_description'));
    const input = el('input', 'tags-settings-desc-input');
    input.type = 'text';
    input.value = target.description ?? '';
    input.setAttribute('aria-label', t('tags.settings.prefix_description'));
    input.addEventListener('change', () => {
      const text = normalizePrefixDescription(input.value);
      if (text === undefined) {
        delete target.description;
      } else {
        target.description = text;
      }
      save();
    });
    line.append(label, input);
    return line;
  };

  /** Commits a prefix field on Enter or change; `check` returns null or the refusal's reason. */
  const prefixField = (value: string, aria: string, check: (raw: string) => string | null, apply: (raw: string) => void): HTMLInputElement => {
    const input = el('input', 'tags-settings-prefix');
    input.type = 'text';
    input.value = value;
    input.setAttribute('aria-label', aria);
    const commit = (): void => {
      const reason = check(input.value);
      input.classList.toggle('invalid', reason !== null);
      input.title = reason ?? '';
      if (reason === null) {
        apply(input.value);
        save();
      }
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      }
    });
    input.addEventListener('change', commit);
    return input;
  };

  const rolesList = el('div', 'rows tags-settings-list');
  const freeList = el('div', 'rows tags-settings-list');
  const addRow = el('div', 'tags-settings-add');

  const renderRoles = (): void => {
    rolesList.textContent = '';
    for (const role of roles) {
      const entry = el('div', 'tags-settings-entry');
      const line = el('div', 'row tags-settings-row');
      line.appendChild(el('span', 'tags-settings-role', roleName(role.role)));
      line.appendChild(chip(role.prefix, role.color, role.description, t(ROLE_PATTERN[role.role])));
      const input = prefixField(
        role.prefix,
        t('tags.settings.role_prefix', { role: roleName(role.role) }),
        (raw) => {
          const prefix = normalizeRolePrefix(raw);
          if (prefix === null) {
            return t('tags.settings.invalid_role_prefix');
          }
          const other = roleHolding(prefix, role);
          if (other !== undefined) {
            return t('tags.settings.prefix_taken_by_role', { role: roleName(other.role) });
          }
          return rows.some((r) => r.prefix === prefix) ? t('tags.settings.prefix_taken_by_row') : null;
        },
        (raw) => {
          role.prefix = normalizeRolePrefix(raw) ?? role.prefix;
        },
      );
      line.append(input, ...colorControls(role));
      entry.append(line, descriptionLine(role));
      rolesList.appendChild(entry);
    }
  };

  const renderRows = (): void => {
    freeList.textContent = '';
    for (const row of rows) {
      const entry = el('div', 'tags-settings-entry');
      const line = el('div', 'row tags-settings-row');
      line.appendChild(el('span', 'tags-settings-role'));
      line.appendChild(chip(row.prefix || 'tag', row.color, row.description));
      const input = prefixField(
        row.prefix,
        t('tags.settings.prefix'),
        (raw) => {
          const prefix = normalizeTagPrefix(raw);
          if (prefix === null || rows.some((r) => r !== row && r.prefix === prefix)) {
            return t('tags.settings.invalid_prefix');
          }
          const role = roleHolding(prefix);
          return role === undefined ? null : t('tags.settings.prefix_taken_by_role', { role: roleName(role.role) });
        },
        (raw) => {
          row.prefix = normalizeTagPrefix(raw) ?? row.prefix;
        },
      );
      // A stored row from before the roles that holds a role's prefix.
      const holder = row.prefix === '' ? undefined : roleHolding(row.prefix);
      if (holder !== undefined) {
        input.classList.add('invalid');
        input.title = t('tags.settings.prefix_taken_by_role', { role: roleName(holder.role) });
      }
      const remove = el('button', 'link-danger', t('tags.settings.remove'));
      remove.type = 'button';
      remove.addEventListener('click', () => {
        rows = rows.filter((r) => r !== row);
        save();
      });
      line.append(input, ...colorControls(row), remove);
      entry.append(line, descriptionLine(row));
      freeList.appendChild(entry);
    }
    if (rows.length === 0) {
      freeList.appendChild(el('p', 'empty', t('tags.settings.no_prefixes')));
    }
  };

  const render = (): void => {
    renderRoles();
    renderRows();
  };

  const addButton = el('button', 'ghost', t('tags.settings.add_prefix'));
  addButton.type = 'button';
  const addPrefix = (): void => {
    rows = [...rows, { prefix: '', color: TAG_AUTO_PALETTE[0] ?? '#d5725a' }];
    render();
    freeList.querySelector<HTMLInputElement>('.tags-settings-entry:last-of-type .tags-settings-prefix')?.focus();
  };
  addButton.addEventListener('click', addPrefix);
  addRow.appendChild(addButton);

  const rolesCard = api.ui.settings.card({ title: t('tags.settings.section.roles'), section: 'roles' });
  rolesCard.block(rolesList);
  const colorsCard = api.ui.settings.card({ title: t('tags.settings.section.colors'), section: 'colors' });
  const colorsBlock = el('div');
  colorsBlock.append(freeList, addRow);
  colorsCard.block(colorsBlock);

  void (async () => {
    try {
      roles = normalizeTagRoles(await api.settings.get<unknown>('prefixRoles'));
      rows = readStoredRows(await api.settings.get<unknown>('prefixColors'));
    } catch {
      rows = [];
    }
    render();
    onChange();
  })();
  render();

  return {
    roles: rolesCard.element,
    colors: colorsCard.element,
    styles: () => ({ prefixes: rows.filter((r) => r.prefix !== ''), roles }),
    followRename: (from, to, keepOld) => {
      const renamed = renamedPrefixRows(rows, from, to, keepOld);
      if (renamed !== rows) {
        rows = renamed;
        render();
        save();
      }
    },
    dispose: () => {
      addButton.removeEventListener('click', addPrefix);
      rolesCard.element.remove();
      colorsCard.element.remove();
    },
  };
}
