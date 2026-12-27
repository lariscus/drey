/** Opens another page of the site in a tab the owner released: by its address, so no script of the page hears a press. */
import type { OwnTabOrder, PageDid, PageFault } from '../../../../shared/plugin-api/web-tabs.js';
import type { Listed } from '../../shared/controls.js';
import { opensUnasked, type PageAsked, type Released } from './own-rule.js';
import type { UsingPorts } from './using.js';

const ADDRESS_MOST = 2000;
const NAME = /^c\d+$/;

/** A place on a page is that page. */
const withoutMark = (address: string): string => address.split('#')[0]!;

/** The page a call asks for; null: it asks for none. */
export function pageAsked({ fill, press, open }: NonNullable<OwnTabOrder['use']>, { links = [] }: Listed, at: string): PageAsked | { readonly fault: PageFault } | null {
  const link = links.find(({ id }) => id === (open ?? press));
  if (link === undefined && open === null) {
    return null;
  }
  if (fill.length > 0 || (open !== null && press !== null)) {
    return { fault: 'one-thing' };
  }
  const labelsOf = (address: string): readonly string[] => links.filter((one) => withoutMark(one.address) === withoutMark(address)).map(({ label }) => label);
  if (link !== undefined) {
    return { address: link.address, labels: [...new Set([link.label, ...labelsOf(link.address)])] };
  }
  if (NAME.test(open!)) {
    return { fault: 'no-control' };
  }
  const url = URL.canParse(open!, at) ? new URL(open!, at) : null;
  if (url === null || url.origin !== new URL(at).origin || url.username !== '' || url.password !== '') {
    return { fault: 'elsewhere' };
  }
  // Only an address that stands on the page to the letter is no word of the model's own.
  const labels = links.some(({ address }) => address === url.href) ? [...new Set(labelsOf(url.href))] : [];
  return url.href.length > ADDRESS_MOST ? { fault: 'too-long' } : { address: url.href, labels: labels.sort((one, other) => Number(one === '') - Number(other === '')) };
}

/** False: he said no. */
export async function openPage({ address, labels }: PageAsked, did: PageDid, { page, ask, open, going }: UsingPorts, released: Released): Promise<boolean> {
  const label = labels.filter((one) => one !== '').join(', ');
  if (!opensUnasked({ address, labels }, released) && !(await ask({ fields: [], button: null, opens: { address, ...(label === '' ? {} : { label }) } }))) {
    return false;
  }
  await open();
  going();
  const said = labels.find((one) => one !== '') ?? new URL(address).pathname;
  if (typeof (await page.load(address)) === 'object') {
    did.fault = { why: 'not-opened', at: said };
  } else {
    did.opened = said;
  }
  return true;
}
