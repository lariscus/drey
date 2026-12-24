/**
 * The licence texts of the third-party packages whose code a build puts into its own files. A package that is bundled
 * no longer lies beside its LICENSE file, so the text has to go along another way, and a build that finds none stops.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Words only a licence itself has. A README that says "MIT" and links to the text does not pass. */
const LICENCE_WORDS = /permission\s+(?:to\s+use|is\s+hereby\s+granted)|redistribution\s+and\s+use|terms\s+and\s+conditions|mozilla public licen[cs]e|gnu (?:lesser |affero )?general public licen[cs]e|unencumbered software|this license gives everyone/i;

export const isLicenceText = (text) => LICENCE_WORDS.test(text);

const LICENCE_FILE = /^(?:licen[cs]e|copying|notice)(?:[.-].*)?$/i;
const README = /^readme(?:\.[\w]+)?$/i;
const README_CHAPTER = /^#+\s*licen[cs]e\b[\s\S]*/im;

const readText = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim();

/** The licence of an installed package: its licence and notice files, else the chapter of its README; null without one. */
export function licenceTextOf(folder) {
  const names = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name).sort();
  const own = names.filter((name) => LICENCE_FILE.test(name)).map((name) => readText(path.join(folder, name))).join('\n\n');
  if (isLicenceText(own)) {
    return own;
  }
  const readme = names.find((name) => README.test(name));
  const chapter = readme === undefined ? '' : (README_CHAPTER.exec(readText(path.join(folder, readme)))?.[0] ?? '');
  return isLicenceText(chapter) ? chapter : null;
}

const PACKAGE_FOLDER = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//;

/** The packages whose code is in the outputs of an esbuild build, as `{ name, folder }`, each folder once. */
export function bundledPackages(metafile) {
  const code = Object.values(metafile.outputs).flatMap((output) => Object.entries(output.inputs).filter(([, part]) => part.bytesInOutput > 0));
  const found = code.map(([file]) => PACKAGE_FOLDER.exec(file.replaceAll('\\', '/'))).filter((match) => match !== null);
  return [...new Map(found.map(([, folder, name]) => [folder, { name, folder }])).values()].sort((a, b) => (a.folder < b.folder ? -1 : 1));
}

/** Name, version, licence and text of bundled packages; `folder` counts from `root`. A missing text is null. */
export function licencesOf(root, packages) {
  return packages.map(({ name, folder }) => {
    const { version, license } = JSON.parse(readFileSync(path.join(root, folder, 'package.json'), 'utf8'));
    return { name: `${name} ${version}`, license: typeof license === 'string' ? license : 'see the text', text: licenceTextOf(path.join(root, folder)) };
  });
}

/** Between two packages of Angular's list. A licence text may hold the same line of dashes, so the name counts too. */
const NEXT_PACKAGE = /^-{80}\n(?=Package: )/m;

/**
 * The packages in the list Angular writes beside a built page (`3rdpartylicenses.txt`). Angular leaves the text out
 * for a package without a licence file; `root`'s installed package is asked then.
 */
export function angularLicences(root, file) {
  if (!existsSync(file)) {
    throw new Error(`no licence list ${file}: build the page in production configuration, which writes it`);
  }
  return `${readFileSync(file, 'utf8').replaceAll('\r\n', '\n')}`.split(NEXT_PACKAGE).filter((part) => part.startsWith('Package: ')).map((part) => {
    const [, name, license, text] = /^Package: (.+)\nLicense: "?(.*?)"?\n([\s\S]*)$/.exec(part);
    const said = text.replace(/\n-{80}\s*$/, '').trim();
    const folder = path.join(root, 'node_modules', name);
    return { name, license, text: isLicenceText(said) ? said : existsSync(folder) ? licenceTextOf(folder) : null };
  });
}

/** One text file of all licences, each once, by name. Throws and names every package without a text. */
export function licenceFile(heading, licences) {
  const without = [...new Set(licences.filter(({ text }) => text === null).map(({ name, license }) => `${name} (${license})`))];
  if (without.length > 0) {
    throw new Error(`bundled without a licence text: ${without.join(', ')}. Neither the package nor its README holds one`);
  }
  const parts = new Map(licences.map(({ name, license, text }) => [`${name}\n${text}`, `${'='.repeat(80)}\n${name}\nLicence: ${license}\n\n${text}\n`]));
  return `${heading}\n\n${[...parts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, part]) => part).join('\n')}`;
}
