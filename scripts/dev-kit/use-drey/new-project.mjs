/** `use:drey <kit> --new <folder>`: writes the kit's starter as the project of a new plugin. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Refusal, writeFiles } from './kit.mjs';

const PLACE = 'starter/';

/** Files that hold text for a program: a name in there is written as inside quotation marks. */
const QUOTED = /\.(?:json|ts)$/;

/** Writes the starter into `folder`, which is missing or empty, with `use-drey.mjs` in its `tools/`. */
export function writeProject({ manifest, files }, folder, { id, name }) {
  if (existsSync(folder) && readdirSync(folder).length > 0) throw new Refusal(`${folder} is not empty.`);
  const starter = [...files].filter(([file]) => file.startsWith(PLACE));
  if (starter.length === 0) throw new Refusal('This kit holds no starter for a new plugin. Take a newer one.');
  const words = { id, name, key: id.replaceAll('-', '_'), sdk: manifest.sdk };
  const filled = starter.map(([file, read]) => [file.slice(PLACE.length), () => fill(file, read().toString('utf8'), words)]);
  writeFiles(new Map([...filled, ['tools/use-drey.mjs', files.get('use-drey.mjs')]]), folder);
  return [`${name} is in ${path.resolve(folder)}. There: npm ci, then npm run use:drey.`];
}

const fill = (file, text, words) =>
  text.replace(/\{\{(id|name|key|sdk)\}\}/g, (_, word) => (QUOTED.test(file) ? JSON.stringify(words[word]).slice(1, -1).replaceAll("'", "\\u0027") : words[word]));
