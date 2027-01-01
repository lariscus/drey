import * as path from 'node:path';
import IntlMessageFormat from 'intl-messageformat';
import { PLUGIN_API_MAJOR } from '../../../shared/plugin-api/versions';
import type { ServicePart } from '../../../shared/plugin-api/service-part';
import { TERMINALS } from '../main/service-host/component-name';
import { meetHost } from '../main/service-host/host-link';
import { startHost } from '../main/service-host/host-starter';
import { TerminalPart } from '../main/service-host/terminal-part';
import { killProcessTree } from '../main/tree-kill';
import texts from '../strings.en.json';

/** What the plugin brings into Drey Service: the one who starts, shows and ends the host of the terminals. */
export const servicePart: ServicePart = {
  id: 'terminal',
  apiVersion: PLUGIN_API_MAJOR,
  componentNames: [TERMINALS],
  start: async (ctx) => {
    const part = new TerminalPart(ctx, {
      start: (folder, mayStay) => startHost(path.join(__dirname, 'host.js'), folder, mayStay),
      meet: (record) => meetHost(record, { role: 'service' }),
      endTree: (pid) => killProcessTree(pid),
      // Only the installer for Windows ends what runs from Drey's folder; on Linux a running program keeps its files over an update.
      replaceable: process.platform === 'win32' && path.basename(process.execPath).toLowerCase() !== 'electron.exe',
      words: (key, params) => String(new IntlMessageFormat(texts[key], 'en').format(params)),
    });
    await part.meet();
    return part;
  },
};
