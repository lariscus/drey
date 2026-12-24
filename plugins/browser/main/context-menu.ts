import { clipboard, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron';
import type { MainPluginContext } from '../../../shared/plugin-api/main-plugin-api.js';
import { isAllowedAddress } from './allowed-address.js';

/** The catalog lookup the menu's labels go through. */
export type MenuText = MainPluginContext['i18n']['t'];

interface MenuContext {
  readonly wc: WebContents;
  readonly params: ContextMenuParams;
  readonly openTab: (url: string) => void;
  readonly t: MenuText;
}

const sep: MenuItemConstructorOptions = { type: 'separator' };

/** Link and image actions; each opens its address in a new browser tab or copies it. */
function mediaItems({ wc, params, openTab, t }: MenuContext): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [];
  if (params.linkURL) {
    items.push(sep, {
      label: t('browser.menu.open_link'),
      enabled: isAllowedAddress(params.linkURL),
      click: () => openTab(params.linkURL),
    });
    items.push({
      label: t('browser.menu.copy_link'),
      click: () => void clipboard.writeText(params.linkURL),
    });
  }

  if (params.mediaType === 'image' && params.srcURL) {
    items.push(sep, {
      label: t('browser.menu.open_image'),
      enabled: isAllowedAddress(params.srcURL),
      click: () => openTab(params.srcURL),
    });
    items.push({
      label: t('browser.menu.copy_image'),
      click: () => wc.copyImageAt(params.x, params.y),
    });
    items.push({
      label: t('browser.menu.copy_image_address'),
      click: () => void clipboard.writeText(params.srcURL),
    });
  }

  return items;
}

/** The clipboard verbs, gated on `params.editFlags`. */
function editItems({ wc, params, t }: MenuContext): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [];
  const canPaste = params.editFlags.canPaste;
  if (params.isEditable || params.selectionText) {
    items.push(sep);
    if (params.isEditable) {
      items.push({
        label: t('browser.menu.cut'),
        enabled: params.editFlags.canCut,
        click: () => wc.cut(),
      });
    }
    items.push({
      label: t('browser.menu.copy'),
      enabled: params.editFlags.canCopy,
      click: () => wc.copy(),
    });
    if (params.isEditable) {
      items.push({ label: t('browser.menu.paste'), enabled: canPaste, click: () => wc.paste() });
    }
    items.push({
      label: t('browser.menu.select_all'),
      enabled: params.editFlags.canSelectAll,
      click: () => wc.selectAll(),
    });
  }

  return items;
}

/** A page's right-click menu: navigation, link / image actions, clipboard verbs and "search the selection". */
export function contextMenuItems(
  wc: WebContents,
  params: ContextMenuParams,
  openTab: (url: string) => void,
  t: MenuText,
): MenuItemConstructorOptions[] {
  const context: MenuContext = { wc, params, openTab, t };
  const items: MenuItemConstructorOptions[] = [];

  items.push(
    {
      label: t('browser.nav.back'),
      enabled: wc.navigationHistory.canGoBack(),
      click: () => wc.navigationHistory.goBack(),
    },
    {
      label: t('browser.nav.forward'),
      enabled: wc.navigationHistory.canGoForward(),
      click: () => wc.navigationHistory.goForward(),
    },
    { label: t('browser.reload'), click: () => wc.reload() },
  );

  items.push(...mediaItems(context), ...editItems(context));

  const selection = params.selectionText.trim();
  if (selection && !params.isEditable) {
    const q = selection.length > 40 ? `${selection.slice(0, 40)}…` : selection;
    items.push(sep, {
      label: t('browser.menu.search', { query: q }),
      click: () => openTab(`https://duckduckgo.com/?q=${encodeURIComponent(selection)}`),
    });
  }

  items.push(sep, {
    label: t('browser.menu.inspect'),
    click: () => wc.inspectElement(params.x, params.y),
  });
  return items;
}
