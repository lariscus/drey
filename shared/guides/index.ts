/** `shared/guides`: the list of the guides, what a prompt says of them, and the tool that reads one (ADR-0175). Import from here. */
export { guideBlock, TAGS_GUIDE } from './guide-block';
export { GUIDE_ID, GUIDE_LIST_ID, GUIDE_LIST_MAX_CHARS, GUIDE_WHEN_MAX_CHARS, guideLines, whenLine } from './guide-list';
export { GUIDE_READ_TOOL, guideAsked, guideReadSpec } from './guide-tool';
