import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';

/**
 * The sample plugin's renderer entry (ADR-0044). Plain DOM, no framework:
 * a dock widget (live active-document read + observe + insert), a command,
 * a settings page (own config + a backend roundtrip), a contributed doc
 * kind (the clock tab, ADR-0044), and an event log.
 */
let bufferEvents = 0;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text: string | null,
  styles: Partial<CSSStyleDeclaration> = {},
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== null) {
    node.textContent = text;
  }
  if (className !== undefined) {
    node.className = className;
  }
  Object.assign(node.style, styles);
  return node;
}

function buildWidget(api: DreyPluginApi): HTMLElement {
  const root = el('div', null, { padding: '10px 12px', font: 'var(--fs-text)/1.5 sans-serif' });

  const title = el('div', 'Sample plugin', {
    fontWeight: '600',
    marginBottom: '6px',
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    fontSize: 'var(--fs-text)',
    opacity: '0.7',
  });
  root.appendChild(title);

  const docLine = el('div', 'No document open', { opacity: '0.75', marginBottom: '4px' });
  const countLine = el('div', 'buffer events: 0', { opacity: '0.75', marginBottom: '8px' });
  root.appendChild(docLine);
  root.appendChild(countLine);

  const insertButton = el('button', 'Insert timestamp', {
    cursor: 'pointer',
    padding: '3px 10px',
    borderRadius: 'var(--radius-control)',
    border: '1px solid rgba(128,128,128,.4)',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    marginRight: '6px',
  });
  insertButton.addEventListener('click', () => {
    const stamp = new Date().toLocaleTimeString(api.i18n.locale, { hourCycle: 'h23' });
    api.documents.insertAtCursor(`\n${stamp} — inserted by the sample plugin\n`);
  });
  root.appendChild(insertButton);

  const rewriteButton = el('button', 'Propose rewrite', {
    cursor: 'pointer',
    padding: '3px 10px',
    borderRadius: 'var(--radius-control)',
    border: '1px solid rgba(128,128,128,.4)',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
  });
  rewriteButton.addEventListener('click', () => {
    const active = api.documents.active();
    if (active === null || active.kind !== 'text') {
      return;
    }
    const after = `${active.buffer}\n\n<!-- sample-plugin rewrite proposal -->\n`;
    void api.documents.requestRewrite({
      path: active.path,
      vaultId: active.vaultId,
      before: active.buffer,
      after,
      title: 'Sample plugin rewrite',
      summary: 'Appends a comment line',
      previewStyle: 'localized',
    });
  });
  root.appendChild(rewriteButton);

  const refresh = (): void => {
    const active = api.documents.active();
    docLine.textContent = active === null ? 'No document open' : `active: ${active.path}`;
    if (active !== null) {
      docLine.textContent += ` (${active.buffer.length} chars${active.dirty ? ', unsaved' : ''})`;
    }
  };
  refresh();
  api.documents.onChange((event) => {
    if (event.type === 'buffer-changed') {
      bufferEvents++;
      countLine.textContent = `buffer events: ${bufferEvents}`;
    }
    refresh();
  });

  return root;
}

/**
 * The settings page, drawn with the builder (plugins/authoring/settings.md): one card, a text row, a button row.
 * The host draws the page title and `description`.
 */
function buildSettingsPage(api: DreyPluginApi, root: HTMLElement): () => void {
  const card = api.ui.settings.card();
  let greeting = '';

  const greetingRow = card.row({
    label: 'Greeting',
    description: 'Sent to the main process by the button below.',
    key: 'sample.greeting',
  });
  const input = greetingRow.text({
    value: '',
    onChange: (value) => {
      greeting = value;
      void api.settings.set('greeting', greeting);
    },
  });

  const pingRow = card.row({ label: 'Backend roundtrip' });
  const status = pingRow.value('—');
  pingRow.button({
    label: 'Ping main process',
    onClick: () => {
      void api.backend.invoke('ping', greeting).then((reply) => {
        status.textContent = JSON.stringify(reply);
      });
    },
  });
  root.appendChild(card.element);

  void api.settings.get<string>('greeting').then((saved) => {
    greeting = saved ?? 'Hello from the sample plugin!';
    input.value = greeting;
  });
  api.backend.on('pong', () => {
    /* the invoke's promise already carries the reply; the push proves events flow */
  });
  return () => card.element.remove();
}

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // A plugin-contributed doc kind (ADR-0044): the pane body, the
    // tab-strip favicon/status slots and the session persist/restore all
    // resolve through this registration.
    let clockSeq = 0;
    // A view the owner may rearrange (`preset`): "Sample" appears next to Notes in the view
    // switcher, with its own docks. The clock kind names it as its home
    // view, so opening a clock tab brings the owner here.
    const sampleView = 'sample.view';
    api.ui.registerView({
      id: sampleView,
      label: 'Sample',
      // bottomH (SDK 1.51): a first height for the bottom dock, when a panel lands there.
      preset: { left: ['sample'], right: ['files'], bottomH: 160 },
    });
    api.commands.register({
      id: 'sample.view',
      label: 'Sample: switch to the Sample view',
      run: () => api.ui.switchView(sampleView),
    });
    api.ui.registerDocKind({
      kind: 'sample-clock',
      homeView: sampleView,
      icon: 'sparkles',
      serialize: () => null, // stateless -- a restored clock just restarts
      restore: (path) => {
        api.documents.addDoc('sample-clock', path, 'Sample clock');
      },
      statusText: () => 'sample clock',
      mount: (host, path) => {
        const root = el('div', null, {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          flex: '1',
          gap: '8px',
          font: 'var(--fs-text)/1.6 sans-serif',
        });
        const face = el('div', '', { fontSize: '40px', fontVariantNumeric: 'tabular-nums' }); // guard: the demo clock's face
        const sub = el('div', `tab ${path} - contributed by the sample plugin`, {
          opacity: '0.7',
        });
        root.appendChild(face);
        root.appendChild(sub);
        const tick = (): void => {
          face.textContent = new Date().toLocaleTimeString(api.i18n.locale, { hourCycle: 'h23' });
        };
        tick();
        const timer = window.setInterval(tick, 1000);
        host.appendChild(root);
        return () => window.clearInterval(timer);
      },
    });

    // Plugin views (SDK 1.124): each gets a tab in the title bar and a
    // switcher in the rail's lower group, pressed together while it is open.
    // On the frame: the host draws the docks and the document area from the
    // description -- each strip holds exactly the panels it names, a region
    // left out has no dock (its toggle is disabled), and a tab is a plugin
    // document `{ kind, path }`, a vault file `{ file: 'notes/x.md' }`, or a
    // diff `{ diff }` (reserved: it opens nothing yet).
    api.ui.registerView({
      id: 'sample.frame',
      label: 'Sample frame',
      icon: 'sparkles',
      order: 90,
      layout: {
        left: { size: 320, panels: ['files'] },
        right: { size: 360, panels: ['sample'] },
        documents: [{ tabs: [{ kind: 'sample-clock', path: 'sample-clock://frame' }] }],
      },
    });
    // In the whole space: the plugin draws everything between the rail and
    // the window's right edge; the host hands in the size it measures and
    // tells every new one while the view shows. The dock toggles are disabled.
    api.ui.registerView({
      id: 'sample.space',
      label: 'Sample space',
      icon: 'layers',
      order: 91,
      mount: (host, size) => {
        const root = el('div', null, {
          display: 'flex',
          flex: '1',
          alignItems: 'center',
          justifyContent: 'center',
          font: 'var(--fs-text)/1.6 sans-serif',
        });
        const line = el('p', null, { opacity: '0.75' });
        line.dataset['sampleSpace'] = 'size';
        const show = (width: number, height: number): void => {
          line.textContent = `The whole space, drawn by the sample plugin: ${width} × ${height} px`;
        };
        show(size.width, size.height);
        root.appendChild(line);
        host.appendChild(root);
        return {
          resize: (next) => show(next.width, next.height),
          dispose: () => root.remove(),
        };
      },
    });

    // The tab-strip entry point: a File menu row minting a fresh clock key.
    api.ui.registerMenuContributions([
      {
        menu: 'file',
        label: 'Sample: open clock tab',
        run: () => {
          api.documents.addDoc('sample-clock', `sample-clock://${++clockSeq}`, 'Sample clock');
        },
      },
    ]);

    api.ui.registerWidget({
      id: 'sample',
      title: 'Sample',
      icon: 'layers',
      defaultDock: 'right',
      defaultOpen: true,
      defaultFlex: 140,
      status: () => `evt ${bufferEvents}`,
      // The header names the open workspace with the host's switcher (SDK 1.226).
      workspaceSwitcher: true,
      tabView: true,
      // shown (SDK 1.52): return false while the panel draws nothing; only a one-panel bottom dock reads it.
      mount: (body) => {
        body.appendChild(buildWidget(api));
        return () => undefined;
      },
    });

    // A mode of a Find panel (SDK 1.54): the host keeps the registry, the
    // plugin that draws the panel (tags) mounts the list and the menu rows.
    api.ui.registerFindMode({
      id: 'sample',
      label: 'Sample',
      order: 90,
      status: (query) => `${query.tags.length + (query.text === '' ? 0 : 1)} terms`,
      menu: () => [],
      mount: (listHost, initial) => {
        const line = document.createElement('p');
        const draw = (query: { readonly text: string }): void => {
          line.textContent = `You searched for "${query.text}".`;
        };
        draw(initial);
        listHost.appendChild(line);
        return {
          update: draw,
          onChange: () => () => undefined,
          dispose: () => line.remove(),
        };
      },
    });

    api.ui.registerSettingsPage({
      id: 'sample',
      label: 'Sample plugin',
      hint: 'Roundtrip & config',
      description: 'A greeting kept in this plugin’s own config, and a roundtrip to its backend.',
      entries: [{ key: 'sample.greeting', label: 'Greeting' }],
      mount: (body) => buildSettingsPage(api, body),
    });

    // A status-bar item (SDK 1.38): text + tooltip + click action, ordered by priority.
    api.ui.createStatusItem({
      text: 'Sample',
      icon: 'sparkles',
      tooltip: 'Insert a timestamp (sample plugin)',
      commandId: 'sample.stamp',
      priority: -10,
    });

    api.commands.register({
      id: 'sample.stamp',
      label: 'Sample: insert timestamp',
      keybinding: 'Mod+Alt+J',
      run: () => {
        api.documents.insertAtCursor(`\n${new Date().toISOString()} — sample command\n`);
      },
    });
  },
};

export default plugin;
