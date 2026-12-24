/**
 * How `npm run lint` divides the files (`lint.mjs`). Nearly all of its time goes into the two rules about promises, and
 * those need the types of a whole project. So a file is linted in the one project that names it, and the parts run side
 * by side, each with the programs of its own files only. Before, every file was looked up in all projects of the ESLint
 * configuration in turn, which built each of them for the last one.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** What is linted; a repository that has not all of these folders lints those it has. */
export const LINT_FOLDERS = ['electron', 'shared', 'src', 'apps', 'libs', 'plugins', 'packages', 'test-support/look'];
/** Files of one part. More parts end sooner, but each builds its program again. */
const PART_FILES = 550;

const slashed = (file) => file.split(path.sep).join('/');

function walk(root, folder, found) {
  for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(root, file, found);
    } else if (entry.name.endsWith('.ts')) {
      found.push(file);
    }
  }
}

/** Every `.ts` file of the linted folders, repo-relative. */
export function lintedFiles(root, folders = LINT_FOLDERS) {
  const found = [];
  for (const folder of folders) if (existsSync(path.join(root, folder))) walk(root, folder, found);
  return found.sort();
}

/** Whether `npm run lint` looks at this file. */
export const isLinted = (file, folders = LINT_FOLDERS) => file.endsWith('.ts') && folders.some((folder) => file.startsWith(`${folder}/`));

/** The projects an ESLint configuration names for its type-aware rules, in its order. */
export const projectsOf = (config) => [...new Set(config.flatMap((block) => block.languageOptions?.parserOptions?.project ?? []))];

/** project -> the files its own list (`files`, `include`) names, as a Set. Reads no source, so it is quick. */
export function homesByProject(ts, root, projects) {
  const fail = (diagnostic) => {
    throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
  };
  const host = { ...ts.sys, getCurrentDirectory: () => root, onUnRecoverableConfigFileDiagnostic: fail };
  const filesOf = (project) => ts.getParsedCommandLineOfConfigFile(path.join(root, project), {}, host).fileNames;
  return new Map(projects.map((project) => [project, new Set(filesOf(project).map((name) => slashed(path.relative(root, name))))]));
}

/** file -> the first project that names it. */
export function homesOf(ts, root, projects) {
  const homes = new Map();
  for (const [project, files] of homesByProject(ts, root, projects)) for (const file of files) if (!homes.has(file)) homes.set(file, project);
  return homes;
}

/** `[{ project, files }]`, largest first. `project` is null for files no project names: ESLint looks through them all. */
export function groupsOf(files, homes) {
  const groups = new Map();
  for (const file of files) {
    const project = homes.get(file) ?? null;
    if (!groups.has(project)) groups.set(project, []);
    groups.get(project).push(file);
  }
  return [...groups].map(([project, own]) => ({ project, files: own })).sort((a, b) => b.files.length - a.files.length);
}

/** Each part a list of groups: a large group is divided, small ones share a part. No file is left out or taken twice. */
export function partsOf(groups, most = PART_FILES) {
  const parts = [];
  const small = [];
  for (const group of groups) {
    const pieces = Math.ceil(group.files.length / most);
    const size = Math.ceil(group.files.length / pieces);
    if (group.files.length < most / 2) small.push(group);
    else for (let at = 0; at < group.files.length; at += size) parts.push([{ ...group, files: group.files.slice(at, at + size) }]);
  }
  let room = 0;
  for (const group of small) {
    if (group.files.length > room) {
      parts.push([]);
      room = most / 2;
    }
    parts.at(-1).push(group);
    room -= group.files.length;
  }
  return parts;
}
