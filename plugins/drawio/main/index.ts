import { existsSync } from 'node:fs';
import * as path from 'node:path';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { DrawingMaker } from './drawing-maker.js';
import { drawInWindow } from './drawing-window.js';

let maker: DrawingMaker | null = null;

/** The main side of the diagrams plugin: makes drawings out of sight (ADR-0184), for the button at a Mermaid block and for the vault tools. */
const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    const hasEditor = (): boolean => existsSync(path.join(__dirname, '..', 'webapp', 'index.html'));
    const made = new DrawingMaker(drawInWindow, hasEditor);
    maker = made;
    // Without the editor there is nothing to offer: a drawing can neither be made nor drawn.
    if (hasEditor()) {
      ctx.drawings.registerEngine(made);
    }
    ctx.ipc.handle('hasEditor', hasEditor);
    ctx.ipc.handle('fromMermaid', (payload) => {
      const source = (payload as { source?: unknown } | null)?.source;
      return typeof source === 'string' ? made.fromMermaid(source) : { mistake: '' };
    });
  },
  deactivate() {
    maker?.close();
    maker = null;
  },
};

export default plugin;
