// i18n: catalog
import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';

/**
 * The Backlinks plugin's dock panel (milestone 54, req-39): follows the
 * focused vault note like Outline and lists every note whose
 * `[[wikilink]]` resolves to it — file, section heading, the linking line
 * — one click opens the linking note at the line. The rows come from the
 * plugin's main-side outlink index (backend `backlinks`), refreshed via
 * the `links-updated` push after every index mutation.
 */

interface BacklinkRow {
  path: string;
  heading: string;
  line: number;
  snippet: string;
  /** Set on a row linking in from another vault (E13-4). */
  vaultId?: string;
}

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

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const state = {
      isVaultText: false,
      activePath: null as string | null,
      activeVault: null as string | null,
      rows: [] as BacklinkRow[],
      error: null as string | null,
      /** The index's first round is not through: the rows are not all there. */
      building: false,
      /** The vaults that could not be read: their links are not among the rows. */
      unread: [] as string[],
      /** For the rows of other vaults: their names. */
      vaultNames: new Map<string, string>(),
      querySeq: 0,
    };

    const listeners = new Set<() => void>();
    const notify = (): void => {
      for (const listener of [...listeners]) {
        listener();
      }
    };

    const pullActive = (): void => {
      const active = api.documents.active();
      const isVaultText = active !== null && active.kind === 'text' && active.vaultId !== null;
      state.isVaultText = isVaultText;
      state.activePath = isVaultText ? active.path : null;
      state.activeVault = isVaultText ? active.vaultId : null;
    };

    const query = async (): Promise<void> => {
      const seq = ++state.querySeq;
      state.error = null;
      state.building = false;
      state.unread = [];
      if (!state.isVaultText || state.activePath === null || state.activeVault === null) {
        state.rows = [];
        notify();
        return;
      }
      try {
        const reply = (await api.backend.invoke('backlinks', {
          path: state.activePath,
          vaultId: state.activeVault,
        })) as { rows?: BacklinkRow[]; error?: string; building?: boolean; unread?: string[] };
        if (seq !== state.querySeq) {
          return; // A newer focus switch already re-queried.
        }
        state.rows = Array.isArray(reply?.rows) ? reply.rows : [];
        state.building = reply?.building === true;
        state.unread = reply?.unread ?? [];
        if (state.rows.some((row) => row.vaultId !== undefined)) {
          state.vaultNames = new Map((await api.vault.listVaults()).map((vault) => [vault.id, vault.name]));
        }
        state.error = typeof reply?.error === 'string' ? reply.error : null;
      } catch (error) {
        if (seq !== state.querySeq) {
          return;
        }
        state.rows = [];
        state.error = error instanceof Error ? error.message : String(error);
      }
      notify();
    };

    pullActive();
    void query();
    api.documents.onChange((event) => {
      if (event.type === 'active-changed' || event.type === 'docs-changed') {
        pullActive();
        notify();
        void query();
      }
    });
    // A save in ANOTHER file (or any index round) can change this note's
    // backlinks; the push says "re-query", the main side scopes it.
    api.backend.on('links-updated', () => {
      void query();
    });

    api.ui.registerWidget({
      id: 'backlinks',
      title: api.i18n.t('backlinks.title'),
      icon: 'link',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 200,
      order: 30,
      flush: true,
      status: () => (state.rows.length > 0 ? `${state.rows.length}` : null),
      mount: (body) => {
        body.classList.add('backlinks-panel');
        const list = el('div', 'list');
        body.append(list);

        const render = (): void => {
          list.textContent = '';
          if (state.error !== null) {
            list.append(api.ui.state({ kind: 'failed', text: state.error }));
            return;
          }
          if (!state.isVaultText) {
            list.append(api.ui.state({ kind: 'empty', text: api.i18n.t('backlinks.empty.no_note') }));
            return;
          }
          if (state.building) {
            list.append(api.ui.state({ kind: 'empty', text: api.i18n.t('backlinks.index_building') }));
          }
          if (state.unread.length > 0) {
            list.append(api.ui.state({ kind: 'failed', text: api.i18n.t('backlinks.unread', { places: state.unread.join(', ') }) }));
          }
          if (state.rows.length === 0) {
            if (!state.building && state.unread.length === 0) {
              list.append(api.ui.state({ kind: 'empty', text: api.i18n.t('backlinks.empty.none') }));
            }
            return;
          }
          for (const row of state.rows) {
            const card = el('button', 'row') as HTMLButtonElement;
            card.type = 'button';
            const file = row.path.slice(row.path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
            const dir = row.path.includes('/') ? row.path.slice(0, row.path.lastIndexOf('/')) : '';
            const head = el('span', 'file', file);
            card.title = `${row.path}:${row.line}`;
            if (row.vaultId !== undefined) {
              const vault = state.vaultNames.get(row.vaultId) ?? row.vaultId;
              card.title = api.i18n.t('backlinks.other_vault', { note: card.title, vault });
            }
            card.appendChild(head);
            if (row.heading !== '') {
              card.appendChild(el('span', 'heading', row.heading));
            } else if (dir !== '') {
              card.appendChild(el('span', 'heading', dir));
            }
            card.appendChild(el('span', 'snippet', row.snippet));
            card.addEventListener('click', () => {
              const vaultId = row.vaultId ?? state.activeVault;
              if (vaultId !== null) {
                void api.documents.open(row.path, row.line, { vaultId });
              }
            });
            list.appendChild(card);
          }
        };

        render();
        listeners.add(render);
        return () => {
          listeners.delete(render);
        };
      },
    });
  },
};

export default plugin;
