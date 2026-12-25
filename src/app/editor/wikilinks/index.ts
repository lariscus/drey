export type {
  WikilinkCandidate,
  WikilinkOccurrence,
  WikilinkResolve,
} from '@markdown-surface/wikilink';
export {
  extractWikilinks,
  makeWikilinkCompletionSource,
  wikilinkDecorations,
  wikilinkRefresh,
  wikilinks,
} from '@markdown-surface/wikilink';
export { WikilinkService } from './wikilink.service';
export { LinkFollower } from './link-follower.service';
