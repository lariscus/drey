import type { BrowserRect } from '../shared/browser.js';
import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { MessageKey } from '../../../shared/i18n';
import { createAssistantBar } from './assistant-bar.js';
import { iconSvg } from './icons.js';
import { loadFailureText } from './load-failure.js';
import { createNoteBox } from './note-box.js';
import type { PointingStore } from './pointing.js';
import type { BrowserPorts, BrowserStore } from './state.js';

/**
 * One pane's chrome for a `browser://` tab, as plain DOM (ADR-0044 rule 2;
 * ported from the old Angular `BrowserTab` component in ADR-0044). It renders *only* the toolbar (back / forward / reload / address
 * bar / find) and an empty `.drey-browser-viewport` placeholder -- the page
 * itself is a main-process `WebContentsView` floated on top, matched
 * frame-by-frame to the placeholder's client rect.
 *
 * The view is created once (in the store: when the tab opens, or for a
 * restored tab when it is first mounted here) and destroyed when the tab
 * leaves the registry; this controller only toggles its visibility (hidden while unmounted, while an overlay is open, during a
 * layout drag, or when there is no page to show) and streams the bounds.
 */
export interface BrowserTabHandle {
  /** The doc's pane gained/lost focus (gates the find chord). */
  setFocused(focused: boolean): void;
  cleanup(): void;
}

export function mountBrowserTab(
  host: HTMLElement,
  tabId: string,
  store: BrowserStore,
  ports: BrowserPorts,
  i18n: Pick<PluginI18nApi, 't'>,
  pointing: PointingStore,
): BrowserTabHandle {
  host.classList.add('drey-browser');

  // -- build -----------------------------------------------------------------

  const toolbar = document.createElement('div');
  toolbar.className = 'drey-browser-toolbar';

  const navButton = (icon: string, title: string): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'drey-browser-nav';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.appendChild(iconSvg(icon as Parameters<typeof iconSvg>[0]));
    return btn;
  };

  const backBtn = navButton('chevron-left', i18n.t('browser.nav.back'));
  const forwardBtn = navButton('chevron-right', i18n.t('browser.nav.forward'));
  const reloadBtn = navButton('refresh-cw', i18n.t('browser.reload'));
  toolbar.append(backBtn, forwardBtn, reloadBtn);

  const address = document.createElement('input');
  address.type = 'text';
  address.className = 'drey-browser-address';
  address.spellcheck = false;
  address.setAttribute('autocapitalize', 'off');
  address.setAttribute('autocomplete', 'off');
  address.placeholder = i18n.t('browser.address');
  toolbar.appendChild(address);

  const assistantBar = createAssistantBar(navButton, i18n, (action) => store.assistantDo(tabId, action));
  toolbar.append(...assistantBar.nodes);

  const pointBtn = navButton('square-mouse-pointer', i18n.t('browser.point'));
  toolbar.appendChild(pointBtn);

  const findbar = document.createElement('div');
  findbar.className = 'drey-browser-findbar';
  findbar.hidden = true;

  const findInput = document.createElement('input');
  findInput.type = 'text';
  findInput.className = 'drey-browser-find-input';
  findInput.spellcheck = false;
  findInput.placeholder = i18n.t('browser.find');

  const findCount = document.createElement('span');
  findCount.className = 'drey-browser-find-count';

  const prevBtn = navButton('chevron-left', i18n.t('browser.find.previous'));
  const nextBtn = navButton('chevron-right', i18n.t('browser.find.next'));
  const closeFindBtn = navButton('x', i18n.t('browser.find.close'));
  findbar.append(findInput, findCount, prevBtn, nextBtn, closeFindBtn);

  const viewport = document.createElement('div');
  viewport.className = 'drey-browser-viewport';

  const crashed = document.createElement('div');
  crashed.className = 'drey-browser-crashed';
  crashed.hidden = true;
  const crashedText = document.createElement('p');
  const crashedReload = document.createElement('button');
  crashedReload.type = 'button';
  crashedReload.textContent = i18n.t('browser.reload');
  crashed.append(crashedText, crashedReload);

  viewport.appendChild(crashed);
  host.append(toolbar, findbar, viewport);
  const noteBox = createNoteBox(viewport, tabId, pointing, i18n);

  // -- render ----------------------------------------------------------------

  /** Local address-bar buffer; true while the user is editing it (don't clobber). */
  let editingAddress = false;

  const shownAddress = (): string => {
    const s = store.tabState(tabId);
    return s?.awaited ?? (s === undefined || s.url === 'about:blank' ? '' : s.url);
  };

  /** The page crashed or did not load: the tab says so, and the native view, painted above all of it, makes room. */
  const notShown = (): boolean => {
    const s = store.tabState(tabId);
    return s !== undefined && (s.crashed || s.failure !== null);
  };

  /** Why he cannot point now, or null; a tab nobody takes notes from has no such button at all. */
  const noPointing = (): MessageKey | null => {
    const s = store.tabState(tabId);
    if (s === undefined || s.url === '' || s.url === 'about:blank' || notShown()) {
      return 'browser.point.no_page';
    }
    if (s.assistant !== null && s.assistant !== 'quiet' && s.assistant !== 'released') {
      return 'browser.point.assistant';
    }
    return s.loading ? 'browser.point.loading' : null;
  };

  const renderPointing = (): void => {
    const on = pointing.isOn(tabId);
    const why = noPointing();
    pointBtn.hidden = pointing.receivers().length === 0;
    pointBtn.disabled = !on && (why !== null || pointing.note(tabId) !== null);
    pointBtn.title = i18n.t(on ? 'browser.point.stop' : (why ?? 'browser.point'));
    pointBtn.setAttribute('aria-label', pointBtn.title);
    pointBtn.setAttribute('aria-pressed', String(on));
    noteBox.render();
  };

  const render = (): void => {
    renderPointing();
    const s = store.tabState(tabId);
    if (s === undefined) {
      return;
    }
    assistantBar.render(s.assistant);
    const reading = s.assistant === 'reading' || s.assistant === 'using';
    toolbar.classList.toggle('drey-browser-worked', reading);
    address.readOnly = reading;
    // Words he wrote are not lost to a click in the toolbar.
    const held = pointing.hasWords(tabId);
    backBtn.disabled = reading || held || !s.canGoBack;
    forwardBtn.disabled = reading || held || !s.canGoForward;
    reloadBtn.disabled = reading || (held && !s.loading);
    backBtn.title = i18n.t(held ? 'browser.note.first' : 'browser.nav.back');
    forwardBtn.title = i18n.t(held ? 'browser.note.first' : 'browser.nav.forward');
    // While the Assistant works, its own Stop is the one that ends a load.
    const wantIcon = s.loading && !reading ? 'x' : 'refresh-cw';
    if (reloadBtn.dataset['icon'] !== wantIcon) {
      reloadBtn.dataset['icon'] = wantIcon;
      reloadBtn.replaceChildren(iconSvg(wantIcon));
    }
    reloadBtn.title = i18n.t(reading ? 'browser.reload' : reloadBtn.disabled ? 'browser.note.first' : s.loading ? 'browser.nav.stop' : 'browser.reload');
    reloadBtn.setAttribute('aria-label', reloadBtn.title);
    if (!editingAddress) {
      address.value = shownAddress();
    }

    findbar.hidden = !s.find.open;
    if (s.find.open && document.activeElement !== findInput) {
      findInput.focus();
    }
    findInput.value = s.find.query;
    if (s.find.matches > 0) {
      findCount.textContent = `${s.find.activeMatch} / ${s.find.matches}`;
    } else if (s.find.query) {
      findCount.textContent = '0 / 0';
    } else {
      findCount.textContent = '';
    }

    crashed.hidden = !notShown();
    if (s.crashed || s.failure !== null) {
      crashedText.textContent = s.failure === null ? i18n.t('browser.crashed') : loadFailureText(i18n, s.failure);
    }
  };

  // -- visibility + bounds -----------------------------------------------------

  let mounted = true;
  let focused = false;
  let lastRect = '';
  let rafId = 0;
  let resizeObs: ResizeObserver | null = null;

  const assertVisibility = (): void => {
    const visible = mounted && !store.hidden() && !notShown() && pointing.note(tabId) === null;
    ports.setVisible({ tabId, visible });
    // The page is painted above the document: the app's tooltip keeps off it.
    viewport.toggleAttribute('data-native-view', visible);
    if (visible) {
      measure(true);
    }
  };

  const measure = (force: boolean): void => {
    if (store.hidden()) {
      return;
    }
    const r: DOMRect = viewport.getBoundingClientRect();
    const key = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
    if (!force && key === lastRect) {
      return;
    }
    lastRect = key;
    const rect: BrowserRect = { x: r.left, y: r.top, width: r.width, height: r.height };
    ports.setBounds({ tabId, rect });
    noteBox.place();
  };

  // -- events ----------------------------------------------------------------

  const update = (): void => {
    render();
    assertVisibility();
  };
  const unsubStore = store.onChange(update);
  const unsubPointing = pointing.onChange(update);
  /** He goes elsewhere himself: the note was about the page he leaves. */
  const leavePage = (): void => {
    pointing.stop(tabId);
    pointing.close(tabId);
  };

  const onAddressFocus = (): void => {
    editingAddress = true;
  };
  const onAddressBlur = (): void => {
    editingAddress = false;
    address.value = shownAddress();
  };
  const submitAddress = (): void => {
    if (address.readOnly) {
      return;
    }
    if (pointing.hasWords(tabId)) {
      noteBox.focus();
      return;
    }
    editingAddress = false;
    leavePage();
    store.navigate(tabId, address.value);
  };
  address.addEventListener('focus', onAddressFocus);
  address.addEventListener('blur', onAddressBlur);
  address.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      submitAddress();
    }
  });

  backBtn.addEventListener('click', () => {
    leavePage();
    store.back(tabId);
  });
  forwardBtn.addEventListener('click', () => {
    leavePage();
    store.forward(tabId);
  });
  pointBtn.addEventListener('click', () => pointing.toggle(tabId));
  reloadBtn.addEventListener('click', () => {
    if (store.tabState(tabId)?.loading) {
      store.stop(tabId);
    } else {
      leavePage();
      store.reload(tabId);
    }
  });
  crashedReload.addEventListener('click', () => store.reload(tabId));

  findInput.addEventListener('input', () => store.find(tabId, findInput.value, true));
  findInput.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      const q = store.tabState(tabId)?.find.query ?? '';
      if (q) {
        store.find(tabId, q, false);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const q = store.tabState(tabId)?.find.query ?? '';
      if (q) {
        store.find(tabId, q, true);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      store.closeFind(tabId);
    }
  });
  prevBtn.addEventListener('click', () => {
    const q = store.tabState(tabId)?.find.query ?? '';
    if (q) {
      store.find(tabId, q, false);
    }
  });
  nextBtn.addEventListener('click', () => {
    const q = store.tabState(tabId)?.find.query ?? '';
    if (q) {
      store.find(tabId, q, true);
    }
  });
  closeFindBtn.addEventListener('click', () => store.closeFind(tabId));

  /** The find chord, document-level like the old component, gated on pane focus. */
  const onDocKey = (event: KeyboardEvent): void => {
    if (!focused) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      store.openFind(tabId);
    } else if (event.key === 'Escape' && pointing.isOn(tabId)) {
      event.preventDefault();
      pointing.stop(tabId);
    } else if (event.key === 'Escape' && (store.tabState(tabId)?.find.open ?? false)) {
      event.preventDefault();
      store.closeFind(tabId);
    }
  };
  document.addEventListener('keydown', onDocKey);

  resizeObs = new ResizeObserver(() => measure(false));
  resizeObs.observe(viewport);
  const onWinResize = (): void => measure(false);
  window.addEventListener('resize', onWinResize);
  // A cheap rAF poll catches splitter / dock drags (the rect moves every
  // frame with no resize event on this element).
  const tick = (): void => {
    measure(false);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  render();
  store.show(tabId);
  assertVisibility();

  return {
    setFocused(next: boolean): void {
      focused = next;
    },
    cleanup(): void {
      mounted = false;
      unsubStore();
      unsubPointing();
      pointing.stop(tabId);
      noteBox.dispose();
      document.removeEventListener('keydown', onDocKey);
      resizeObs?.disconnect();
      resizeObs = null;
      window.removeEventListener('resize', onWinResize);
      cancelAnimationFrame(rafId);
      ports.setVisible({ tabId, visible: false });
    },
  };
}
