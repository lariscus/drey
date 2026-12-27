/**
 * The built-in web tools (milestone 79, ADR-0063): `web_search` over the
 * provider chosen in Settings and `web_fetch` with its private-address
 * guard. Pure of Drey: the assistant's toolbox (electron/mcp-client/) and
 * Mission Control's turns in the engine (req-534) both call them.
 */
export { WEB_SEARCH_SPEC, WEB_SEARCH_TOOL_NAME, formatSearchHits, runWebSearch } from './web-search';
export { WEB_FETCH_SPEC, WEB_FETCH_TOOL_NAME, capText, fetchWebPage, htmlToMarkdown, LITTLE_TEXT, parseFetchUrl, renderFetched, runWebFetch, type FetchedPage } from './web-fetch';
export { isBlocked, parseBlockedSites, siteOf, type BlockedList, type ListFault } from './blocked-sites';
export { addressesIn, addressesTyped, linksOf } from './page-links';
export { defaultLookup, isLocalName, isPrivateAddress } from './address-guard';
export { contentOf, type PageContent, type PagePicture } from './page-content';
export { fetchPicture } from './picture-fetch';
export { SiteGate, type SiteGateDeps } from './site-gate';
export { withPdf } from './pdf-page';
export type { AddressLookup } from './web-fetch';
