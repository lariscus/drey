import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from '../../packages/web-tools/src';
import { GUIDE_READ_TOOL } from '../../shared/guides';
import { REPO_TOOL_NAMES } from '../../shared/repo-tools';
import { TASKS_LIST_TOOL_NAME } from '../../shared/tasks-list-tool';
import { VAULT_TOOL_NAMES } from '../../shared/vault-tools';
import { WEB_PICTURE_TOOL_NAME } from '../../shared/web-picture-tool';
import { WEB_PAGE_OPEN_TOOL_NAME, WEB_PAGE_USE_TOOL_NAME, WEB_TAB_READ_TOOL_NAME, WEB_TAB_USE_TOOL_NAME, WEB_TABS_LIST_TOOL_NAME } from '../../shared/web-tab-tools';
import { WEB_NEEDS_YOU_TOOL_NAME } from '../web-tabs/page-reading';

/**
 * The names of the vault, repository, web and guide tools are Drey's own in every call, also in one they do not ride: a tool
 * under such a name would answer past the read check or the approval. `tasks_list` is no part of the vault set for a
 * model; the Assistant brings its own.
 */
export const DREY_TOOL_NAMES: ReadonlySet<string> = new Set([
  ...[...VAULT_TOOL_NAMES].filter((name) => name !== TASKS_LIST_TOOL_NAME),
  ...REPO_TOOL_NAMES,
  WEB_FETCH_TOOL_NAME,
  WEB_PICTURE_TOOL_NAME,
  WEB_SEARCH_TOOL_NAME,
  WEB_NEEDS_YOU_TOOL_NAME,
  WEB_PAGE_OPEN_TOOL_NAME,
  WEB_PAGE_USE_TOOL_NAME,
  WEB_TABS_LIST_TOOL_NAME,
  WEB_TAB_READ_TOOL_NAME,
  WEB_TAB_USE_TOOL_NAME,
  GUIDE_READ_TOOL,
]);
