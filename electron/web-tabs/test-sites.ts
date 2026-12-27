/**
 * Sites a test serves on this computer under invented names, for the pages of the Assistant's tabs: the rule about
 * addresses closes this computer to them, and no test may ask a real site. Only this file reads the variable, the
 * package leaves the file out (`electron-builder.yml`), and a packaged Drey does not ask for it (`sites.ts`).
 */
export const TEST_SITES_VARIABLE = 'DREY_E2E_WEB_SITES';

/** `ferries.example:27466,wharf.example:27467`: these names with these ports, and only names nobody can own. */
export function testSites(named: string | undefined): ((url: URL) => readonly string[] | null) | undefined {
  const sites = new Set((named ?? '').split(',').map((site) => site.trim()).filter((site) => /^[a-z0-9.-]+\.example:\d+$/.test(site)));
  return sites.size === 0 ? undefined : (url) => (sites.has(`${url.hostname}:${url.port}`) ? ['127.0.0.1'] : null);
}
