import type { TagSearchHit, TagSearchQuery } from './types.js';

/**
 * A Markdown document that lists the hits: one line on the query, then a section `## <path>:<line>` per hit with its full
 * text. Hits of more than one vault also name theirs.
 */
export function formatSearchResultsDoc(
  query: TagSearchQuery,
  hits: readonly Pick<TagSearchHit, 'path' | 'line' | 'text' | 'vaultId'>[],
  vaultName: (vaultId: string) => string = (vaultId) => vaultId,
): string {
  const several = new Set(hits.map((hit) => hit.vaultId)).size > 1;
  const tags = query.tags.map((tag) => `#${tag.replace(/^#/, '')}`).join(' ');
  const text = query.text.trim();
  const asked = [tags, text === '' ? '' : `"${text}"`].filter((part) => part !== '').join(' + ') || '(everything)';
  const parts = ['# Search results', `${asked}: ${hits.length} ${hits.length === 1 ? 'section' : 'sections'}`];
  for (const hit of hits) {
    const vault = several && hit.vaultId !== undefined ? ` (${vaultName(hit.vaultId)})` : '';
    parts.push(`## ${hit.path}:${hit.line}${vault}`, hit.text.trim());
  }
  return `${parts.join('\n\n')}\n`;
}
