import type { PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';

/** A part of the base that is started like a plugin's window half: always on, and no row in Settings. */
export function basePartDescriptor(id: string, name: string): PluginDescriptorForRenderer {
  const version = '1.0.0';
  return { id, name, version, status: 'active', manifest: { id, name, version, apiVersion: 1, renderer: 'builtin' }, builtin: true };
}
