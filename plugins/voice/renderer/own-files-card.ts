// i18n: catalog
/** Settings → Voice → Own files: the user's own program and model folder, and which answers they read. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { OWN_USES, type VoiceSetup } from '../shared/voice-setup.js';
import type { Ask } from './reading-card.js';

/** The two things on the disk the user points at; the main side opens the dialog and remembers the place. */
const PLACES = ['program', 'model'] as const;

export function ownFilesCard(api: DreyPluginApi, setup: VoiceSetup, ask: Ask): HTMLElement {
  const t = api.i18n.t.bind(api.i18n);
  const card = api.ui.settings.card();
  card.row({ label: t('voice.own.use'), key: 'voice.own' }).select({
    value: setup.own,
    options: OWN_USES.map((use) => ({ value: use, label: t(`voice.own.use.${use}`) })),
    onChange: (use) => ask('choose-own', use),
  });
  for (const place of PLACES) {
    const row = card.row({ label: t(`voice.settings.${place}`), description: t(`voice.settings.${place}.description`), key: `voice.${place}` });
    // Shown, not typed: the window must not be able to name a program that is started.
    row.text({ value: setup[place] ?? '', wide: true, mono: true, disabled: true, onChange: () => undefined }).title = setup[place] ?? '';
    row.button({ label: t('voice.settings.choose'), onClick: () => ask(`choose-${place}`) });
  }
  if (setup.ownFault !== null) {
    const reason = document.createElement('p');
    reason.className = 'status-error voice-fault';
    reason.textContent = t(`voice.fault.${setup.ownFault}`);
    card.block(reason);
  }
  return card.element;
}

/** The line that folds the card away. */
export function ownFilesFold(api: DreyPluginApi, toggle: () => void): { readonly element: HTMLButtonElement; show(open: boolean): void } {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'voice-fold';
  button.addEventListener('click', toggle);
  const label = document.createElement('span');
  label.textContent = api.i18n.t('voice.own');
  return {
    element: button,
    show: (open) => {
      button.setAttribute('aria-expanded', String(open));
      button.replaceChildren(api.ui.icon(open ? 'chevron-down' : 'chevron-right', 16), label);
    },
  };
}
