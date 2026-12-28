import type { PackageServer } from '../../../../shared/agent-plugins';
import { isLoopbackHost } from '../../../../shared/config/local-endpoint';
import type { MessageKey } from '../../../../shared/i18n';

/** Where a server of a folder is: a program here, an address here, or one on the internet. `list`: in the list, else where he agrees. */
export function serverPlace(server: PackageServer, where: 'list' | 'look'): MessageKey {
  if (server.kind === 'stdio') {
    return where === 'list' ? 'settings.folders.program' : 'settings.folders.starts_program';
  }
  if (isLoopbackHost(new URL(server.url).hostname)) {
    return where === 'list' ? 'settings.folders.address_here' : 'settings.folders.reaches_here';
  }
  return where === 'list' ? 'settings.folders.address' : 'settings.folders.reaches_address';
}
