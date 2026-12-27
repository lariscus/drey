/** The tools that list and read the web pages the owner has open himself (ADR-0183), by the names both sides know them. */
export const WEB_TABS_LIST_TOOL_NAME = 'web_tabs_list';
export const WEB_TAB_READ_TOOL_NAME = 'web_tab_read';
/** Uses one of them, once he released it on a card (ADR-0193). */
export const WEB_TAB_USE_TOOL_NAME = 'web_tab_use';

/** They open a page in a tab of the Assistant's, and work with it (ADR-0189). */
export const WEB_PAGE_OPEN_TOOL_NAME = 'web_page_open';
export const WEB_PAGE_USE_TOOL_NAME = 'web_page_use';

const OWN_TABS_TOOLS: ReadonlySet<string> = new Set([WEB_TABS_LIST_TOOL_NAME, WEB_TAB_READ_TOOL_NAME, WEB_TAB_USE_TOOL_NAME]);

export const readsOwnTabs = (tool: string): boolean => OWN_TABS_TOOLS.has(tool);

/**
 * The source of a conversation that read, or listed, web pages the owner has open himself (ADR-0183). It is more than a
 * name: from then on only certain addresses are opened, and every program over MCP asks. So it is never the one cut off.
 */
export const OWN_TABS_SOURCE = 'your open web tabs'; // i18n-ignore -- a mark in the chat's file, the same in every language
