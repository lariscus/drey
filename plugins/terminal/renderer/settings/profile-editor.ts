// i18n: catalog
import type { DreyPluginApi, SettingsCardHandle, SettingsRowHandle } from '../../../../shared/plugin-api/renderer';
import type { PickResult } from '../../shared/protocol';
import type { OwnProfile, TerminalSettingsStore } from './settings-store';

/**
 * The slot right of the field column (owner correction 2026-11-26): every edit
 * field has one width and one left edge; the folder button sits in the slot,
 * which stays empty on the other rows.
 */
function slot(api: DreyPluginApi, button?: { icon: string; label: string; run: () => void }): HTMLElement {
  const span = document.createElement('span');
  span.className = 'term-set-slot';
  if (button !== undefined) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'icon-btn';
    node.title = button.label;
    node.setAttribute('aria-label', button.label);
    node.append(api.ui.icon(button.icon));
    node.addEventListener('click', button.run);
    span.append(node);
  }
  return span;
}

function wide(control: HTMLElement): HTMLElement {
  control.classList.add('sc-wide', 'term-set-field');
  return control;
}

/**
 * An own profile open for editing (board *Settings*, approved 2026-11-26):
 * Name, Program with its picker, Arguments, Start in (the project folder,
 * home, a fixed folder with its own row) and Environment, each saved when
 * the field is left, like every Settings field.
 */
export function mountProfileEditor(api: DreyPluginApi, card: SettingsCardHandle, store: TerminalSettingsStore, own: OwnProfile): void {
  const t = api.i18n.t.bind(api.i18n);
  const save = (patch: Partial<Omit<OwnProfile, 'id'>>): void => void store.updateOwn(own.id, patch);
  const row = (label: string, description?: string): SettingsRowHandle =>
    card.row({ label, sub: true, ...(description !== undefined ? { description } : {}) });

  const name = row(t('terminal.settings.name'));
  wide(name.text({ value: own.name, onChange: (value) => save({ name: value }) }));
  name.custom(slot(api));

  const program = row(t('terminal.settings.program'));
  const programField = program.text({ value: own.program, onChange: (value) => save({ program: value }) });
  wide(programField);
  const choose = async (): Promise<void> => {
    const { path } = (await api.backend.invoke('pickProgram', null)) as PickResult;
    if (path !== null) {
      programField.value = path;
      save({ program: path });
    }
  };
  program.custom(slot(api, { icon: 'folder', label: t('terminal.settings.choose'), run: () => void choose() }));

  const args = row(t('terminal.settings.args'));
  wide(args.text({ value: own.args, onChange: (value) => save({ args: value }) }));
  args.custom(slot(api));

  const start = row(t('terminal.settings.start_in'));
  wide(
    start.select({
      value: own.startIn,
      options: [
        { value: 'vault', label: t('terminal.settings.start_project') },
        { value: 'home', label: t('terminal.settings.start_home') },
        { value: 'folder', label: t('terminal.settings.start_folder') },
      ],
      onChange: (value) => save({ startIn: value as OwnProfile['startIn'] }),
    }),
  );
  start.custom(slot(api));

  if (own.startIn === 'folder') {
    const folder = row(t('terminal.settings.folder'));
    const folderField = folder.text({ value: own.folder, onChange: (value) => save({ folder: value }) });
    wide(folderField);
    const pick = async (): Promise<void> => {
      const { path } = (await api.backend.invoke('pickFolder', null)) as PickResult;
      if (path !== null) {
        folderField.value = path;
        save({ folder: path });
      }
    };
    folder.custom(slot(api, { icon: 'folder', label: t('terminal.settings.choose'), run: () => void pick() }));
  }

  const env = row(t('terminal.settings.env'), t('terminal.settings.env_desc'));
  env.element.classList.add('term-set-top');
  const area = document.createElement('textarea');
  area.value = own.env;
  area.rows = 3;
  area.spellcheck = false;
  area.setAttribute('aria-label', t('terminal.settings.env'));
  area.addEventListener('change', () => save({ env: area.value }));
  env.custom(wide(area));
  env.custom(slot(api));
}
