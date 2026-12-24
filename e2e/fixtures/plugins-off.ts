import optionalPlugins from '../../scripts/optional-plugins.json';

/**
 * The `plugins` section a launch is seeded with. A test that sets none gets `sample` off, as before. Whatever the
 * test sets, the plugins that have unit tests only (`scripts/optional-plugins.json`) are off too, unless the test
 * lists the id in `plugins.enabled`: no spec covers them, so a launch has no use for their menus, file handlers
 * and settings pages (and none for the time they take to load).
 */
export function pluginsOffByDefault(configured: unknown): { disabled: string[]; enabled?: string[] } {
  const given = (configured ?? { disabled: ['sample'] }) as { disabled?: string[]; enabled?: string[] };
  const asked = new Set(given.enabled ?? []);
  const disabled = [...(given.disabled ?? [])];
  for (const id of optionalPlugins.unitOnly) {
    if (!asked.has(id) && !disabled.includes(id)) {
      disabled.push(id);
    }
  }
  return { ...given, disabled };
}
