/** The files a text of Pia's names: as a picture, behind a link, or by their path in a sentence. Code blocks hold none. */
import { pathsIn } from '../../../shared/vault-tools';

export interface FileRef {
  /** The path or the name it goes by. */
  readonly ref: string;
  /** The target as it is written in the Markdown; absent: it stands in no link. */
  readonly written?: string;
  /** It stands there as a picture. */
  readonly shown?: true;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|$(?![\s\S]))/gm;
const LINK = /(!?)\[[^\]\n]*\]\((?:<([^>\n]+)>|([^()\s]+(?:\([^()\s]*\)[^()\s]*)*))(?:[ \t]+"[^"\n]*")?\)/g;
/** A name between backticks is whole, with its spaces. */
const QUOTED = /`([^`\n]+)`/g;
const WIKILINK = /(!?)\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;

export function refsIn(text: string, is: { readonly document: (path: string) => boolean; readonly picture: (path: string) => boolean }): readonly FileRef[] {
  const linked: FileRef[] = [];
  const take = (shown: string, target: string): string => {
    // `plan.pdf#page=3` leads into the file.
    linked.push({ ref: target.trim().replace(/#[^#]*$/, ''), written: target.trim(), ...(shown === '' ? {} : { shown: true as const }) });
    return ' ';
  };
  const rest = text
    .replace(FENCE, '\n')
    .replace(LINK, (_all, shown: string, angled: string | undefined, plain: string | undefined) => take(shown, angled ?? plain ?? ''))
    .replace(WIKILINK, (_all, shown: string, target: string) => take(shown, target));
  const isWanted = ({ ref }: FileRef): boolean => is.document(ref) || is.picture(ref);
  const quoted = [...rest.matchAll(QUOTED)].map(([, name]) => name!.trim());
  return [...linked.filter(isWanted), ...[...new Set([...quoted, ...pathsIn(rest)])].filter(is.document).map((ref) => ({ ref }))];
}
