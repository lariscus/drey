import type {
  CodeMirrorModules,
  DreyPluginApi,
  EditorSurfaceContext,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import {
  buildOutlineTree,
  parentKeys,
  scanOutline,
  sectionOccurrences,
  type OutlineNode,
} from '../shared/outline.js';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/**
 * The document-slot surface the user interacted with last (caret moved,
 * typed, focused). The outline targets the ACTIVE document only, so a
 * record is used solely while its vault and path match the active ones.
 * Both come from the surface context's live getters at update time.
 */
interface TrackedSurface {
  readonly path: string | null;
  readonly vaultId: string | null;
  readonly view: EditorView;
}

/**
 * The Outline plugin (req-28): the open note's heading tree as a dock
 * panel — collapsible levels, click an entry to jump to the heading,
 * the row at the caret highlighted. Renderer-only: it scans the live
 * buffer of the focused pane's document (doc scope), so every line it
 * shows is fresh — no disk index, no stale-line resolution needed for
 * the tree itself.
 */
const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // -- state ---------------------------------------------------------------
    const state = {
      isText: false,
      activePath: null as string | null,
      activeVault: null as string | null,
      buffer: '',
      /** 1-based caret line in the active document, for the row highlight. */
      caretLine: null as number | null,
      /** The header's collapse-all toggle (session-only). */
      allCollapsed: false,
    };
    /** Per-document expand/collapse state: doc key -> node key -> collapsed. */
    const collapsedByDoc = new Map<string, Map<string, boolean>>();
    const docKey = (): string => `${state.activeVault ?? ''}\u0000${state.activePath ?? ''}`;
    const collapsedFor = (): Map<string, boolean> => {
      let map = collapsedByDoc.get(docKey());
      if (map === undefined) {
        map = new Map();
        collapsedByDoc.set(docKey(), map);
      }
      return map;
    };

    const listeners = new Set<() => void>();
    const notify = (): void => {
      for (const listener of [...listeners]) {
        listener();
      }
    };
    /** Fine-grained: only the caret highlight moves (fires per keystroke). */
    let applyHighlight: (() => void) | null = null;

    const entriesNow = (): ReturnType<typeof scanOutline> =>
      state.isText ? scanOutline(state.buffer) : [];

    // -- active document: the focused pane's live buffer ---------------------
    const offsetToLine = (buffer: string, offset: number): number => {
      let line = 1;
      const end = Math.min(offset, buffer.length);
      for (let i = 0; i < end; i++) {
        if (buffer.charCodeAt(i) === 10) {
          line++;
        }
      }
      return line;
    };
    const pullActive = (): void => {
      const active = api.documents.active();
      const isText = active !== null && active.kind === 'text';
      state.isText = isText;
      state.activePath = isText ? active.path : null;
      state.activeVault = isText ? active.vaultId : null;
      state.buffer = isText ? active.buffer : '';
      state.caretLine =
        isText && active.caret !== null
          ? offsetToLine(active.buffer, active.caret)
          : null;
    };
    pullActive();
    // The chips other plugins set on this document's sections (SDK 1.69).
    api.ui.onSectionStatesChange(() => notify());
    api.documents.onChange((event) => {
      if (event.type === 'active-changed' || event.type === 'docs-changed') {
        pullActive();
        notify();
        return;
      }
      if (event.type === 'buffer-changed' && event.path === state.activePath && event.vaultId === state.activeVault) {
        state.buffer = event.content;
        notify();
      }
    });

    // -- editor extension: track the focused surface's caret ------------------
    // There is no selection event in the document API, so the caret line
    // (for the highlight) and the reveal target (for clicks) come from an
    // `updateListener` on the document-slot surfaces, built from the HOST's
    // CodeMirror modules (ADR-0044 rule 1).
    let tracked: TrackedSurface | null = null;
    // A document without a vault: its surface names the active vault, so the path decides alone.
    const showsActive = (surface: TrackedSurface): boolean =>
      surface.path === state.activePath && (state.activeVault === null || surface.vaultId === state.activeVault);
    const onCaretMoved = (surface: TrackedSurface, line: number): void => {
      tracked = surface;
      if (showsActive(surface)) {
        state.caretLine = line;
        applyHighlight?.();
      }
    };
    api.editor.registerExtension('document', (context: EditorSurfaceContext) => {
      const cm: CodeMirrorModules = api.editor.cm;
      return cm.view.EditorView.updateListener.of((update: ViewUpdate) => {
        if (!(update.selectionSet || update.docChanged || update.focusChanged)) {
          return;
        }
        const view = update.view;
        const head = view.state.selection.main.head;
        onCaretMoved({ path: context.path(), vaultId: context.vaultId(), view }, view.state.doc.lineAt(head).number);
      });
    });

    // -- navigation ------------------------------------------------------------
    /**
     * Jumps to a heading of the ACTIVE document. Preferred path: dispatch
     * the caret move straight into the tracked editor view — that works
     * for every doc shape (vault note, scratch tab, pinned external tab)
     * and can never open a duplicate tab. `documents.open` is only the
     * fallback for vault docs when no view was tracked yet (it resolves
     * non-vault paths against the active vault and would only raise an
     * error banner for them).
     */
    const reveal = async (line: number): Promise<void> => {
      const surface = tracked !== null && showsActive(tracked) ? tracked : null;
      if (surface !== null) {
        try {
          const doc = surface.view.state.doc;
          const target = doc.line(Math.max(1, Math.min(line, doc.lines)));
          surface.view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
          surface.view.focus();
          return;
        } catch {
          // The view died since (tab closed / pane switch) — fall through.
        }
      }
      if (state.activeVault !== null && state.activePath !== null) {
        await api.documents.open(state.activePath, line, { vaultId: state.activeVault });
      }
    };
    /**
     * The line a rendered row should jump to, resolved against the CURRENT
     * buffer via the node's stable key — the row's line was scanned at
     * render time and a keystroke inside the ~150 ms event debounce can
     * shift it (same fold as the tasks panel's `resolveTaskLine`).
     */
    const resolveLine = (key: string, fallbackLine: number): number => {
      const find = (nodes: readonly OutlineNode[]): number | null => {
        for (const node of nodes) {
          if (node.key === key) {
            return node.entry.line;
          }
          const inChildren = find(node.children);
          if (inChildren !== null) {
            return inChildren;
          }
        }
        return null;
      };
      return find(buildOutlineTree(scanOutline(state.buffer))) ?? fallbackLine;
    };

    // -- the Outline dock panel -------------------------------------------------
    api.ui.registerWidget({
      id: 'outline',
      title: api.i18n.t('outline.title'),
      icon: 'list',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 220,
      order: 20,
      flush: true,
      status: () => {
        const count = entriesNow().length;
        return count > 0 ? `${count}` : null;
      },
      headerActions: (host) => {
        const row = el('div', 'outline-hdr');
        const fold = el('button', 'icon-btn') as HTMLButtonElement;
        fold.type = 'button';
        fold.appendChild(api.ui.icon('chevrons-down-up'));
        const renderFold = (): void => {
          const label = api.i18n.t(state.allCollapsed ? 'outline.expand_all' : 'outline.collapse_all');
          fold.classList.toggle('on', state.allCollapsed);
          fold.setAttribute('aria-pressed', String(state.allCollapsed));
          fold.setAttribute('aria-label', label);
          fold.title = label;
        };
        fold.addEventListener('click', () => {
          state.allCollapsed = !state.allCollapsed;
          const collapsed = collapsedFor();
          if (state.allCollapsed) {
            for (const key of parentKeys(buildOutlineTree(entriesNow()))) {
              collapsed.set(key, true);
            }
          } else {
            collapsed.clear();
          }
          notify();
        });
        renderFold();
        listeners.add(renderFold);
        row.appendChild(fold);
        host.appendChild(row);
        return () => {
          listeners.delete(renderFold);
        };
      },
      mount: (body) => {
        body.classList.add('outline-panel');
        const tree = el('div', 'tree');
        tree.setAttribute('role', 'tree');
        tree.setAttribute('aria-label', api.i18n.t('outline.tree'));
        body.append(tree);

        /** The visible rows in document order, for the caret highlight. */
        let visibleRows: { line: number; el: HTMLElement }[] = [];

        const applyHighlightNow = (): void => {
          let current: HTMLElement | null = null;
          if (state.caretLine !== null) {
            // The last visible row at or above the caret: the entry itself,
            // or — when its own subtree is collapsed — the nearest visible
            // ancestor (entries precede their subtree in document order).
            for (const row of visibleRows) {
              if (row.line <= state.caretLine) {
                current = row.el;
              } else {
                break;
              }
            }
          }
          for (const row of visibleRows) {
            row.el.classList.toggle('current', row.el === current);
            if (row.el === current) {
              row.el.setAttribute('aria-current', 'true');
            } else {
              row.el.removeAttribute('aria-current');
            }
          }
        };

        const render = (): void => {
          tree.textContent = '';
          visibleRows = [];
          if (!state.isText) {
            tree.append(api.ui.state({ kind: 'empty', text: api.i18n.t('outline.empty.no_note') }));
            return;
          }
          const entries = scanOutline(state.buffer);
          if (entries.length === 0) {
            tree.append(api.ui.state({ kind: 'empty', text: api.i18n.t('outline.empty.no_headings') }));
            return;
          }
          const collapsed = collapsedFor();
          const occurrences = sectionOccurrences(entries);
          const states = new Map(
            (state.activeVault === null || state.activePath === null
              ? []
              : api.ui.sectionStates(state.activeVault, state.activePath)
            ).map((s) => [`${s.title}\u0000${s.occurrence}`, s] as const),
          );

          const renderNodes = (nodes: readonly OutlineNode[], depth: number): void => {
            for (const node of nodes) {
              const hasChildren = node.children.length > 0;
              const isCollapsed =
                hasChildren && (state.allCollapsed || collapsed.get(node.key) === true);

              // Board 9e: 4 px, plus 16 per level below the first.
              const row = el('div', 'row');
              row.setAttribute('role', 'treeitem');
              row.setAttribute('aria-level', String(depth));
              row.style.paddingLeft = `${4 + (depth - 1) * 16}px`;

              if (hasChildren) {
                const twist = el('button', 'twist');
                twist.type = 'button';
                const twistLabel = api.i18n.t(isCollapsed ? 'outline.expand' : 'outline.collapse');
                twist.title = twistLabel;
                twist.setAttribute('aria-label', twistLabel);
                twist.setAttribute('aria-expanded', String(!isCollapsed));
                row.setAttribute('aria-expanded', String(!isCollapsed));
                twist.appendChild(api.ui.icon(isCollapsed ? 'chevron-right' : 'chevron-down', 16));
                twist.addEventListener('click', () => {
                  if (isCollapsed) {
                    if (state.allCollapsed) {
                      // This note may never have been folded: write down what it shows, then open the one.
                      state.allCollapsed = false;
                      for (const key of parentKeys(buildOutlineTree(entries))) {
                        collapsed.set(key, true);
                      }
                    }
                    collapsed.delete(node.key);
                  } else {
                    collapsed.set(node.key, true);
                  }
                  notify();
                });
                row.appendChild(twist);
              } else {
                row.appendChild(el('span', 'twist-sp'));
              }

              const label = el('button', 'label', node.entry.title);
              label.type = 'button';
              label.title = node.entry.title;
              label.addEventListener('click', () => {
                void reveal(resolveLine(node.key, node.entry.line));
              });
              row.appendChild(label);

              const occurrence = occurrences.get(node.entry.line);
              const chipState =
                occurrence === undefined ? undefined : states.get(`${node.entry.title}\u0000${occurrence}`);
              if (chipState !== undefined) {
                const chip = el('span', `chip chip-${chipState.tone}`, api.i18n.lookup(chipState.labelKey, chipState.params));
                chip.dataset['state'] = chipState.id;
                row.appendChild(chip);
              }

              visibleRows.push({ line: node.entry.line, el: row });
              tree.appendChild(row);
              if (!isCollapsed) {
                renderNodes(node.children, depth + 1);
              }
            }
          };
          renderNodes(buildOutlineTree(entries), 1);
          applyHighlightNow();
        };

        render();
        listeners.add(render);
        applyHighlight = applyHighlightNow;
        return () => {
          listeners.delete(render);
          applyHighlight = null;
        };
      },
    });
  },
};

export default plugin;
