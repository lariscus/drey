/** The guide for plugin authors as the kit carries it: a link that leads out of the guide becomes plain text. */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The guide's files, relative to `plugins/`. */
const guideFiles = (plugins) => ['AUTHORING.md', 'TUTORIAL.md', ...readdirSync(path.join(plugins, 'authoring')).sort().map((file) => `authoring/${file}`)];

/** `text` of `file` with only the links kept that stay inside `files` or lead to a web page. */
export function linksInside(text, file, files) {
  return text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (link, label, target) => {
    if (/^(?:https?:|#)/.test(target)) return link;
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(file), target.split('#')[0]));
    return files.includes(at) ? link : label;
  });
}

export function writeDocs(repoRoot, into) {
  const plugins = path.join(repoRoot, 'plugins');
  const files = guideFiles(plugins);
  mkdirSync(path.join(into, 'authoring'), { recursive: true });
  for (const file of files) writeFileSync(path.join(into, file), linksInside(readFileSync(path.join(plugins, file), 'utf8').replaceAll('\r\n', '\n'), file, files));
}
