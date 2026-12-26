/**
 * The built-in web tools (milestone 79, ADR-0063): `web_search` over the
 * provider chosen in Settings and `web_fetch` with its private-address
 * guard. Pure of Drey: the assistant's toolbox (electron/mcp-client/) and
 * Mission Control's turns in the engine (req-534) both call them.
 */
export { WEB_SEARCH_SPEC, WEB_SEARCH_TOOL_NAME, formatSearchHits, runWebSearch } from './web-search';
export { WEB_FETCH_SPEC, WEB_FETCH_TOOL_NAME, capText, htmlToMarkdown, parseFetchUrl, renderFetched, runWebFetch, runWebFetchBy } from './web-fetch';
export { withPdf } from './pdf-page';
export type { AddressLookup } from './web-fetch';
