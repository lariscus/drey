// i18n: catalog
/**
 * The three ways out of Drey for a 3D or CAD file (req-637, ADR-0066):
 * Windows' default program, a program chosen per extension, File Explorer.
 * The work is done by the plugin's main side; this file draws the buttons
 * and the small *Open with* menu.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { extensionOf, type ModelRef } from '../shared/formats';
import { programLabel } from '../shared/settings';
import type { Translate } from './i18n';
import type { ProgramList } from './program-list';

export interface FileActions {
  openDefault(ref: ModelRef): Promise<void>;
  reveal(ref: ModelRef): Promise<void>;
  /** The buttons of the info card and the Details pane: default program, Open with ▾, Reveal. */
  buttons(ref: ModelRef, options: { readonly primary: boolean }): HTMLElement[];
}

export function createFileActions(api: DreyPluginApi, t: Translate, programs: ProgramList): FileActions {
  const request = (ref: ModelRef): { vaultId: string | null; path: string } => ({ vaultId: ref.vaultId, path: ref.path });

  const run = async (method: string, payload: unknown): Promise<void> => {
    try {
      await api.backend.invoke(method, payload);
    } catch (error) {
      failed(error);
    }
  };

  const failed = (error: unknown): void => {
    api.ui.toast({ text: t('model_viewer.action_failed', { message: error instanceof Error ? error.message : String(error) }) });
  };

  const chooseAndOpen = async (ref: ModelRef): Promise<void> => {
    const ext = extensionOf(ref.path);
    try {
      if (!(await programs.choose(ext))) {
        return;
      }
    } catch (error) {
      failed(error);
      return;
    }
    api.ui.toast({ text: t('model_viewer.open_with.remembered', { ext, program: programLabel(programs.programFor(ext) ?? '') }) });
    await run('openWith', request(ref));
  };

  const menuItem = (label: string, onPick: () => void): HTMLButtonElement => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'mv-menu-item';
    item.textContent = label;
    item.addEventListener('click', onPick);
    return item;
  };

  const openMenu = (anchor: HTMLElement, ref: ModelRef): void => {
    const menu = document.createElement('div');
    menu.className = 'mv-menu';
    menu.setAttribute('role', 'menu');
    const close = (): void => {
      menu.remove();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
      anchor.setAttribute('aria-expanded', 'false');
    };
    const outside = (event: Event): void => {
      if (!menu.contains(event.target as Node)) {
        close();
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
        anchor.focus();
      }
    };
    const program = programs.programFor(extensionOf(ref.path));
    if (program !== null) {
      menu.append(menuItem(programLabel(program), () => (close(), void run('openWith', request(ref)))));
      const sep = document.createElement('div');
      sep.className = 'mv-menu-sep';
      menu.append(sep);
    }
    menu.append(menuItem(t('model_viewer.open_with.choose'), () => (close(), void chooseAndOpen(ref))));
    document.body.append(menu);
    api.ui.holdOverlay(menu);
    const rect = anchor.getBoundingClientRect();
    const below = rect.bottom + 4 + menu.offsetHeight < window.innerHeight;
    menu.style.left = `${Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${below ? rect.bottom + 4 : rect.top - 4 - menu.offsetHeight}px`;
    anchor.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    menu.querySelector<HTMLButtonElement>('button')?.focus();
  };

  const button = (label: string, icon: string | null, classes: readonly string[], onClick: (el: HTMLButtonElement) => void): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.classList.add(...classes);
    if (icon !== null) {
      el.append(api.ui.icon(icon));
    }
    el.append(document.createTextNode(label));
    el.addEventListener('click', () => onClick(el));
    return el;
  };

  return {
    openDefault: (ref) => run('openDefault', request(ref)),
    reveal: (ref) => run('reveal', request(ref)),
    buttons: (ref, { primary }) => {
      const withMenu = button(t('model_viewer.open_with'), null, ['btn'], (el) => openMenu(el, ref));
      withMenu.append(api.ui.icon('chevron-down'));
      withMenu.setAttribute('aria-haspopup', 'menu');
      withMenu.setAttribute('aria-expanded', 'false');
      return [
        button(t('model_viewer.open_default'), 'external-link', primary ? ['btn', 'primary'] : ['btn'], () => void run('openDefault', request(ref))),
        withMenu,
        button(t('model_viewer.reveal'), 'folder', ['btn', 'quiet'], () => void run('reveal', request(ref))),
      ];
    },
  };
}
