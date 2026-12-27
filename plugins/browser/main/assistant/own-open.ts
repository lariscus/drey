/** Opens another page of the site in a tab the owner released: by its address, so no script of the page hears a press. */
import type { OwnTabOrder, PageDid, PageFault } from '../../../../shared/plugin-api/web-tabs.js';
import type { Listed } from '../../shared/controls.js';
import { opensUnasked, type PageAsked, type Released } from './own-rule.js';
import type { UsingPorts } from './using.js';

const ADDRESS_MOST = 2000;
const NAME = /^c\d+$/;

/** The page a call asks for; null: it asks for none. */
export function pageAsked({ fill, press, open }: NonNullable<OwnTabOrder['use']>, { links = [] }: Listed, at: string): PageAsked | { readonly fault: PageFault } | null {
  const link = links.find(({ id }) => id === (open ?? press));
  if (link === undefined && open === null) {
    return null;
  }
  if (fill.length > 0 || (open !== null && press !== null)) {
    return { fault: 'one-thing' };
  }
  if (link !== undefined) {
    return link;
  }
  if (NAME.test(open!)) {
    return { fault: 'no-control' };
  }
  const url = URL.canParse(open!, at) ? new URL(open!, at) : null;
  if (url === null || url.origin !== new URL(at).origin || url.username !== '' || url.password !== '') {
    return { fault: 'elsewhere' };
  }
  return url.href.length > ADDRESS_MOST ? { fault: 'too-long' } : { address: url.href, label: links.find(({ address }) => address === url.href)?.label ?? null };
}

/** False: he said no. */
export async function openPage({ address, label }: PageAsked, did: PageDid, { page, ask, open, going }: UsingPorts, released: Released): Promise<boolean> {
  if (!opensUnasked({ address, label }, released) && !(await ask({ fields: [], button: null, opens: { address, ...(label === null || label === '' ? {} : { label }) } }))) {
    return false;
  }
  await open();
  going();
  const said = label === null || label === '' ? new URL(address).pathname : label;
  if (typeof (await page.load(address)) === 'object') {
    did.fault = { why: 'not-opened', at: said };
  } else {
    did.opened = said;
  }
  return true;
}
