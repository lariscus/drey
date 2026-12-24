// i18n: catalog
/**
 * Settings → 3D models (req-637, board "Settings → 3D models"): Viewer,
 * Info card, Open with — three cards of the shared builder (SDK 1.87),
 * saved on change like every Settings page.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { normalizeExtension } from '../shared/formats';
import { LENGTH_UNITS, isLengthUnit } from '../shared/units';
import type { StringKey, Translate } from './i18n';
import type { ProgramList } from './program-list';
import type { SettingsStore } from './settings-store';

function iconButton(api: DreyPluginApi, icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-btn';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(api.ui.icon(icon));
  button.addEventListener('click', onClick);
  return button;
}

function viewerCard(api: DreyPluginApi, t: Translate, store: SettingsStore): HTMLElement {
  const card = api.ui.settings.card({ title: t('model_viewer.settings.viewer'), section: 'viewer' });
  card.row({ label: t('model_viewer.settings.unit'), key: 'model_viewer.unit' }).select({
    value: store.value.unit,
    options: LENGTH_UNITS.map((unit) => ({ value: unit, label: t(`model_viewer.settings.unit.${unit}` as StringKey) })),
    onChange: (value) => void (isLengthUnit(value) ? store.set('unit', value) : undefined),
  });
  card.row({ label: t('model_viewer.settings.grid'), key: 'model_viewer.grid' }).toggle({ value: store.value.grid, onChange: (on) => void store.set('grid', on) });
  card.row({ label: t('model_viewer.settings.bbox'), key: 'model_viewer.bbox' }).toggle({ value: store.value.boundingBox, onChange: (on) => void store.set('boundingBox', on) });
  return card.element;
}

function chipList(api: DreyPluginApi, t: Translate, store: SettingsStore): HTMLElement {
  const list = document.createElement('div');
  list.className = 'mv-chips';
  const draw = (): void => {
    list.replaceChildren();
    for (const ext of store.value.infoExtensions) {
      const chip = document.createElement('span');
      chip.className = 'mv-chip';
      chip.append(document.createTextNode(ext));
      const remove = iconButton(api, 'x', t('model_viewer.settings.info.remove', { ext }), () => {
        void store.set('infoExtensions', store.value.infoExtensions.filter((e) => e !== ext)).then(draw);
      });
      remove.classList.add('mv-chip-x');
      chip.append(remove);
      list.append(chip);
    }
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'mv-chip mv-chip-add';
    add.append(api.ui.icon('plus'), document.createTextNode(t('model_viewer.settings.info.add')));
    add.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'mv-chip-input';
      input.setAttribute('aria-label', t('model_viewer.settings.info.add'));
      const commit = (): void => {
        const ext = normalizeExtension(input.value);
        if (ext !== null && !store.value.infoExtensions.includes(ext)) {
          void store.set('infoExtensions', [...store.value.infoExtensions, ext]).then(draw);
        } else {
          draw();
        }
      };
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'Escape') {
          draw();
        }
      });
      input.addEventListener('blur', commit, { once: true });
      add.replaceWith(input);
      input.focus();
    });
    list.append(add);
  };
  draw();
  return list;
}

function infoCard(api: DreyPluginApi, t: Translate, store: SettingsStore): HTMLElement {
  const card = api.ui.settings.card({ title: t('model_viewer.settings.info'), section: 'info' });
  card.row({ label: t('model_viewer.settings.info.row'), description: t('model_viewer.settings.info.description'), key: 'model_viewer.info' });
  card.block(chipList(api, t, store));
  return card.element;
}

function openWithCard(api: DreyPluginApi, t: Translate, programs: ProgramList): HTMLElement {
  const holder = document.createElement('div');
  /** Runs one change of the list and shows the result; what fails is a notice, the list stays. */
  const change = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
      draw();
    } catch (error) {
      api.ui.toast({ text: error instanceof Error ? error.message : String(error) });
    }
  };
  const draw = (): void => {
    const card = api.ui.settings.card({ title: t('model_viewer.settings.open_with'), section: 'open-with' });
    for (const entry of programs.value) {
      const row = card.row({ label: entry.extension });
      // Shown, not typed: a program is chosen in the dialog, which the main side opens and remembers.
      row.text({ value: entry.program, wide: true, disabled: true, onChange: () => undefined });
      row.custom(iconButton(api, 'folder', t('model_viewer.settings.program.choose'), () => void change(() => programs.choose(entry.extension))));
      row.custom(iconButton(api, 'trash', t('model_viewer.settings.program.remove'), () => void change(() => programs.remove(entry.extension))));
    }
    const adder = card.row({ label: t('model_viewer.settings.program.extension') });
    const ext = document.createElement('input');
    ext.type = 'text';
    ext.className = 'mv-adder-ext';
    ext.setAttribute('aria-label', t('model_viewer.settings.program.extension'));
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn';
    add.append(api.ui.icon('plus'), document.createTextNode(t('model_viewer.settings.program.add')));
    add.addEventListener('click', () => {
      const extension = normalizeExtension(ext.value);
      if (extension === null) {
        ext.focus();
        return;
      }
      void change(() => programs.choose(extension));
    });
    adder.custom(ext);
    adder.custom(add);
    holder.replaceChildren(card.element);
  };
  draw();
  return holder;
}

export function registerSettingsPage(api: DreyPluginApi, t: Translate, store: SettingsStore, programs: ProgramList): () => void {
  return api.ui.registerSettingsPage({
    id: 'model-viewer',
    label: t('model_viewer.settings.label'),
    hint: t('model_viewer.settings.hint'),
    sections: [
      { id: 'viewer', label: t('model_viewer.settings.viewer') },
      { id: 'info', label: t('model_viewer.settings.info') },
      { id: 'open-with', label: t('model_viewer.settings.open_with') },
    ],
    entries: [
      { key: 'model_viewer.unit', label: t('model_viewer.settings.unit'), section: 'viewer' },
      { key: 'model_viewer.grid', label: t('model_viewer.settings.grid'), section: 'viewer' },
      { key: 'model_viewer.bbox', label: t('model_viewer.settings.bbox'), section: 'viewer' },
      { key: 'model_viewer.info', label: t('model_viewer.settings.info.row'), section: 'info' },
    ],
    mount: (body) => {
      const parts: HTMLElement[] = [];
      void Promise.all([store.ready, programs.ready]).then(() => {
        parts.push(viewerCard(api, t, store), infoCard(api, t, store), openWithCard(api, t, programs));
        body.append(...parts);
      });
      return () => parts.forEach((part) => part.remove());
    },
  });
}
