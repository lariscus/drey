// i18n: catalog
import type { DreyPluginApi, TerminalAppearance } from '../../../../shared/plugin-api/renderer';
import { TERMINAL_SETTINGS } from '../../shared/settings-keys';
import { CURSOR_STYLES, FONT_SIZE_RANGE, loadAppearance, SCROLLBACK_RANGE } from '../appearance';
import { PROGRAM_CLIPBOARD, programClipboard } from '../clipboard-ask';
import { mountProfilesCard, type ProfilesCardState } from './profiles-card';
import { TerminalSettingsStore } from './settings-store';

/** What the page tells the plugin: the look changed, or the profiles did. */
export interface TerminalSettingsEvents {
  appearanceChanged(appearance: TerminalAppearance): void;
}

/**
 * Settings → Terminal (req-601c, board *Settings* approved by the
 * owner on 2026-11-26): *Profiles*, *Appearance*, *Behaviour*. Every field
 * saves at once into the plugin's device config; the page redraws after a
 * change, the open terminals take a new look at once.
 */
export function registerTerminalSettings(api: DreyPluginApi, events: TerminalSettingsEvents): void {
  const t = api.i18n.t.bind(api.i18n);
  void api.ui.registerSettingsPage({
    id: 'terminal',
    label: t('terminal.settings.label'),
    hint: t('terminal.settings.hint'),
    sections: [
      { id: 'profiles', label: t('terminal.settings.profiles') },
      { id: 'appearance', label: t('terminal.settings.appearance') },
      { id: 'behaviour', label: t('terminal.settings.behaviour') },
    ],
    entries: [
      { key: TERMINAL_SETTINGS.defaultProfile, label: t('terminal.settings.default_profile'), section: 'profiles' },
      { key: TERMINAL_SETTINGS.includeWindowsTerminal, label: t('terminal.settings.include_wt'), section: 'profiles' },
      { key: TERMINAL_SETTINGS.fontFamily, label: t('terminal.settings.font'), section: 'appearance' },
      { key: TERMINAL_SETTINGS.fontSize, label: t('terminal.settings.font_size'), section: 'appearance' },
      { key: TERMINAL_SETTINGS.scrollback, label: t('terminal.settings.scrollback'), section: 'appearance' },
      { key: TERMINAL_SETTINGS.confirmClose, label: t('terminal.settings.confirm_close'), section: 'behaviour' },
      { key: TERMINAL_SETTINGS.confirmPaste, label: t('terminal.settings.confirm_paste'), section: 'behaviour' },
      { key: TERMINAL_SETTINGS.programClipboard, label: t('terminal.settings.program_clipboard'), section: 'behaviour' },
      { key: TERMINAL_SETTINGS.reopenOnStart, label: t('terminal.settings.reopen'), section: 'behaviour' },
    ],
    mount(el: HTMLElement): () => void {
      const state: ProfilesCardState = { open: null };
      let disposed = false;
      let pending: ReturnType<typeof setTimeout> | null = null;
      // While a redraw is on its way the page says so (aria-busy): a spec waits for it, a reader's tool hears it.
      el.dataset['terminalSettings'] = '';
      let drawing = 0;
      const draw = async (refresh: boolean): Promise<void> => {
        drawing += 1;
        el.setAttribute('aria-busy', 'true');
        const page = document.createElement('div');
        page.className = 'term-settings';
        await mountProfilesCard(api, page, store, state, refresh, (again) => schedule(again));
        await mountAppearanceCard(api, page, store, events);
        await mountBehaviourCard(api, page, store);
        if (!disposed) {
          el.replaceChildren(page);
        }
        drawing -= 1;
        if (drawing === 0) {
          el.removeAttribute('aria-busy');
        }
      };
      // A change redraws on the next tick, after the caller's own follow-up (an added profile opens).
      const schedule = (refresh = false): void => {
        if (pending !== null) {
          clearTimeout(pending);
        }
        pending = setTimeout(() => void draw(refresh), 0);
      };
      const store = new TerminalSettingsStore(api, () => schedule());
      void draw(false);
      return () => {
        disposed = true;
        if (pending !== null) {
          clearTimeout(pending);
        }
        el.replaceChildren();
      };
    },
  });
}

async function mountAppearanceCard(api: DreyPluginApi, el: HTMLElement, store: TerminalSettingsStore, events: TerminalSettingsEvents): Promise<void> {
  const t = api.i18n.t.bind(api.i18n);
  const look = await loadAppearance(api);
  const card = api.ui.settings.card({ title: t('terminal.settings.appearance'), section: 'appearance' });
  const set = async (key: string, value: unknown): Promise<void> => {
    await store.set(key, value, false);
    events.appearanceChanged(await loadAppearance(api));
  };
  card.row({ label: t('terminal.settings.font'), description: t('terminal.settings.font_desc'), key: TERMINAL_SETTINGS.fontFamily }).text({
    value: look.fontFamily ?? '',
    onChange: (value) => void set(TERMINAL_SETTINGS.fontFamily, value.trim()),
  });
  card.row({ label: t('terminal.settings.font_size'), key: TERMINAL_SETTINGS.fontSize }).number({
    value: look.fontSize ?? 13,
    ...FONT_SIZE_RANGE,
    onChange: (value) => void set(TERMINAL_SETTINGS.fontSize, value),
  });
  card.row({ label: t('terminal.settings.cursor') }).select({
    value: look.cursorStyle ?? 'block',
    options: CURSOR_STYLES.map((style) => ({ value: style, label: t(`terminal.settings.cursor_${style}`) })),
    onChange: (value) => void set(TERMINAL_SETTINGS.cursorStyle, value),
  });
  card.row({ label: t('terminal.settings.blink') }).toggle({
    value: look.cursorBlink ?? true,
    onChange: (value) => void set(TERMINAL_SETTINGS.cursorBlink, value),
  });
  card.row({ label: t('terminal.settings.scrollback'), key: TERMINAL_SETTINGS.scrollback }).number({
    value: look.scrollback ?? 10_000,
    ...SCROLLBACK_RANGE,
    step: 1000,
    onChange: (value) => void set(TERMINAL_SETTINGS.scrollback, value),
  });
  el.append(card.element);
}

async function mountBehaviourCard(api: DreyPluginApi, el: HTMLElement, store: TerminalSettingsStore): Promise<void> {
  const t = api.i18n.t.bind(api.i18n);
  const [confirm, paste, clipboard, reopen] = await Promise.all([
    store.get<boolean>(TERMINAL_SETTINGS.confirmClose, true),
    store.get<boolean>(TERMINAL_SETTINGS.confirmPaste, true),
    programClipboard(api),
    store.get<boolean>(TERMINAL_SETTINGS.reopenOnStart, true),
  ]);
  const card = api.ui.settings.card({ title: t('terminal.settings.behaviour'), section: 'behaviour' });
  card
    .row({ label: t('terminal.settings.confirm_close'), description: t('terminal.settings.confirm_close_desc'), key: TERMINAL_SETTINGS.confirmClose })
    .toggle({ value: confirm, onChange: (value) => void store.set(TERMINAL_SETTINGS.confirmClose, value, false) });
  card
    .row({ label: t('terminal.settings.confirm_paste'), description: t('terminal.settings.confirm_paste_desc'), key: TERMINAL_SETTINGS.confirmPaste })
    .toggle({ value: paste, onChange: (value) => void store.set(TERMINAL_SETTINGS.confirmPaste, value, false) });
  card
    .row({ label: t('terminal.settings.program_clipboard'), description: t('terminal.settings.program_clipboard_desc'), key: TERMINAL_SETTINGS.programClipboard })
    .select({
      value: clipboard,
      options: PROGRAM_CLIPBOARD.map((choice) => ({ value: choice, label: t(`terminal.settings.program_clipboard_${choice}`) })),
      onChange: (value) => void store.set(TERMINAL_SETTINGS.programClipboard, value, false),
    });
  card
    .row({ label: t('terminal.settings.reopen'), description: t('terminal.settings.reopen_desc'), key: TERMINAL_SETTINGS.reopenOnStart })
    .toggle({ value: reopen, onChange: (value) => void store.set(TERMINAL_SETTINGS.reopenOnStart, value, false) });
  el.append(card.element);
}
