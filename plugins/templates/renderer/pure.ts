/** The frontmatter strip the template previews need. */
import { frontmatterEnd } from '../../../shared/frontmatter-end';

/** `text` without its leading frontmatter block (plus following blank lines); LF and CRLF alike (req-50). */
export function stripFrontmatter(text: string): string {
  const end = frontmatterEnd(text);
  return end === 0 ? text : text.slice(end).replace(/^(\r?\n)+/, '');
}
