/**
 * The list a test serves on this computer, in place of the publisher's: no test may ask a real site. Only this file
 * reads the variable, the package leaves the file out (`electron-builder.yml`), and a packaged Drey does not ask for it
 * (`list-address.ts`).
 */
export const TEST_LIST_VARIABLE = 'DREY_E2E_PLUGIN_LIST';

/** Undefined without the variable; null for an empty one, which means no list at all; only an address on this computer counts. */
export function testList(named: string | undefined): string | null | undefined {
  return named === undefined ? undefined : /^http:\/\/127\.0\.0\.1:\d+\/[\w./-]+$/.test(named) ? named : null;
}
