// i18n: catalog
import type { DreyPluginApi, SettingsRowHandle } from '../../../../shared/plugin-api/renderer';
import type { MessageKey } from '../../../../shared/i18n';
import type { TerminalProfile, TerminalProfileSource } from '../../shared/protocol';
import { TERMINAL_SETTINGS } from '../../shared/settings-keys';
import { mountProfileEditor } from './profile-editor';
import { quoteArg, type OwnProfile, type TerminalSettingsStore } from './settings-store';

const SOURCE_KEY: Record<TerminalProfileSource, MessageKey> = {
  builtin: 'terminal.source.builtin',
  powershell: 'terminal.source.powershell',
  visualstudio: 'terminal.source.visual_studio',
  wsl: 'terminal.source.wsl',
  git: 'terminal.source.git',
  fragment: 'terminal.source.fragment',
  windowsterminal: 'terminal.source.windows_terminal',
  ssh: 'terminal.source.ssh',
  own: 'terminal.source.own',
};

function iconButton(api: DreyPluginApi, icon: string, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(api.ui.icon(icon));
  button.addEventListener('click', run);
  return button;
}

/** The terminal glyph before the name and the quiet source tag after it (board *Settings*). */
function decorate(api: DreyPluginApi, row: SettingsRowHandle, tag: string, dim: boolean): void {
  row.element.classList.add('term-set-profile');
  row.element.classList.toggle('term-set-hidden', dim);
  const name = row.element.querySelector('.sc-name');
  const chip = document.createElement('span');
  chip.className = 'term-set-tag';
  chip.textContent = tag;
  name?.append(chip);
  const glyph = api.ui.icon('terminal');
  glyph.classList.add('term-set-glyph');
  row.element.prepend(glyph);
}

function commandOf(program: string, args: readonly string[] | string): string {
  const tail = typeof args === 'string' ? args : args.map(quoteArg).join(' ');
  return [program, tail].filter((part) => part !== '').join(' ');
}

export interface ProfilesCardState {
  /** The own profile open for editing, if any. */
  open: string | null;
}

/**
 * The *Profiles* card (board *Settings*, approved 2026-11-26): the default,
 * one row per profile with its source and command line, hide / copy for a
 * found profile, edit / remove for an own one, *Include Windows Terminal
 * profiles*, *Refresh profiles* and *Add profile*.
 */
export async function mountProfilesCard(
  api: DreyPluginApi,
  el: HTMLElement,
  store: TerminalSettingsStore,
  state: ProfilesCardState,
  refresh: boolean,
  redraw: (refresh: boolean) => void,
): Promise<void> {
  const t = api.i18n.t.bind(api.i18n);
  const [profiles, own, includeWt] = await Promise.all([
    store.profiles(refresh),
    store.own(),
    store.get<boolean>(TERMINAL_SETTINGS.includeWindowsTerminal, true),
  ]);
  const card = api.ui.settings.card({ title: t('terminal.settings.profiles'), section: 'profiles' });
  const shown = profiles.filter((profile) => !profile.hidden);
  card.row({ label: t('terminal.settings.default_profile'), key: TERMINAL_SETTINGS.defaultProfile }).select({
    value: shown.find((profile) => profile.isDefault)?.id ?? '',
    options: shown.map((profile) => ({ value: profile.id, label: profile.name })),
    onChange: (value) => void store.set(TERMINAL_SETTINGS.defaultProfile, value),
  });

  for (const profile of profiles.filter((candidate) => candidate.source !== 'own')) {
    foundRow(api, card.row({ label: profile.name, description: commandOf(profile.program, profile.args) }), profile, store);
  }
  for (const entry of own) {
    ownRow(api, card, entry, profiles, store, state, redraw);
  }

  card.row({ label: t('terminal.settings.include_wt'), description: t('terminal.settings.include_wt_desc'), key: TERMINAL_SETTINGS.includeWindowsTerminal }).toggle({
    value: includeWt,
    onChange: (value) => void store.set(TERMINAL_SETTINGS.includeWindowsTerminal, value),
  });
  const actions = card.row({ label: '' });
  actions.element.classList.add('term-set-actions');
  // The board's buttons carry a glyph before their label.
  actions.button({ label: t('terminal.settings.refresh'), onClick: () => redraw(true) }).prepend(api.ui.icon('refresh-cw'));
  actions
    .button({
      label: t('terminal.settings.add'),
      onClick: () => void store.addOwn(t('terminal.settings.new_profile')).then((id) => (state.open = id)),
    })
    .prepend(api.ui.icon('plus'));
  el.append(card.element);
}

function foundRow(api: DreyPluginApi, row: SettingsRowHandle, profile: TerminalProfile, store: TerminalSettingsStore): void {
  const t = api.i18n.t.bind(api.i18n);
  decorate(api, row, t(profile.hidden ? 'terminal.settings.hidden' : SOURCE_KEY[profile.source]), profile.hidden);
  const hideLabel = t(profile.hidden ? 'terminal.settings.show' : 'terminal.settings.hide');
  row.custom(iconButton(api, profile.hidden ? 'eye-off' : 'eye', hideLabel, () => void store.setHidden(profile.id, !profile.hidden)));
  row.custom(
    iconButton(api, 'copy', t('terminal.settings.copy'), () => void store.addOwn(t('terminal.settings.copy_name', { name: profile.name }), profile)),
  );
}

function ownRow(
  api: DreyPluginApi,
  card: ReturnType<DreyPluginApi['ui']['settings']['card']>,
  own: OwnProfile,
  profiles: readonly TerminalProfile[],
  store: TerminalSettingsStore,
  state: ProfilesCardState,
  redraw: (refresh: boolean) => void,
): void {
  const t = api.i18n.t.bind(api.i18n);
  const known = profiles.find((profile) => profile.id === `own:${own.id}`);
  const description = known !== undefined || own.program.trim() === '' ? commandOf(own.program, own.args) : t('terminal.settings.not_found', { program: own.program });
  const row = card.row({ label: own.name, ...(description !== '' ? { description } : {}) });
  decorate(api, row, t(known?.hidden === true ? 'terminal.settings.hidden' : 'terminal.source.own'), known?.hidden === true);
  const open = state.open === own.id;
  row.custom(
    iconButton(api, open ? 'chevron-up' : 'pencil', t(open ? 'terminal.settings.close_edit' : 'terminal.settings.edit'), () => {
      state.open = open ? null : own.id;
      redraw(false);
    }),
  );
  row.custom(
    iconButton(api, 'trash', t('terminal.settings.remove'), () => {
      void api.ui
        .confirm({ title: t('terminal.settings.remove_title'), message: t('terminal.settings.remove_message', { name: own.name }), confirmLabel: t('terminal.settings.remove'), danger: true })
        .then((yes) => (yes ? store.removeOwn(own.id) : undefined));
    }),
  );
  if (open) {
    mountProfileEditor(api, card, store, own);
  }
}
