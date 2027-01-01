import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { MANIFEST_FILE, readManifest, readServers, refused, SERVERS_FILE, type PackageFinding, type PackageReading, type PackageReason, type PackageServer, type PackageSkill } from '../../shared/agent-plugins';
import { filesBeside, FILE_MAX } from '../../shared/node/skill-folder';
import { parseSkill, SKILL_FILE } from '../../shared/skills';
import { hidesSigns } from '../../shared/visible-text';
import { isPathInside } from '../path-guard';

type Kind = 'file' | 'folder';
type Place = { readonly real: string; readonly size: number } | { readonly reason: PackageReason };

/** Where `rel` really lies. A link may lead inside the package and nowhere else. */
async function placeOf(root: string, rel: string, kind: Kind): Promise<Place> {
  const at = path.join(root, rel);
  try {
    await fsp.lstat(at);
  } catch (error) {
    return { reason: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
  }
  try {
    const real = await fsp.realpath(at);
    if (!isPathInside(root, real)) {
      return { reason: 'outside' };
    }
    const stat = await fsp.stat(real);
    return (kind === 'file' ? stat.isFile() : stat.isDirectory()) ? { real, size: stat.size } : { reason: 'form' };
  } catch {
    return { reason: 'unreadable' };
  }
}

async function textOf(root: string, rel: string): Promise<{ readonly text: string } | { readonly reason: PackageReason }> {
  const place = await placeOf(root, rel, 'file');
  if ('reason' in place) {
    return place;
  }
  if (place.size > FILE_MAX) {
    return { reason: 'large' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(await fsp.readFile(place.real)) };
  } catch {
    return { reason: 'unreadable' };
  }
}

/** What a folder in the Agent Plugins form brings along (ADR-0204). Nothing of it is started, and nothing is fetched. */
export async function readPackage(folder: string): Promise<PackageReading> {
  const root = await fsp.realpath(folder).catch(() => null);
  if (root === null) {
    return refused(folder, 'missing');
  }
  const manifest = await textOf(root, MANIFEST_FILE);
  if ('reason' in manifest) {
    return refused(MANIFEST_FILE, manifest.reason);
  }
  const head = readManifest(manifest.text);
  if (head.kind === 'refused') {
    return head;
  }
  const { form, ...rest } = head.value;
  const skills = await skillsIn(root);
  const servers = await serversIn(root, form);
  const hooks: readonly PackageFinding[] = 'text' in (await textOf(root, 'hooks.json')) ? [{ at: 'hooks.json', reason: 'not-run' }] : [];
  return { kind: 'read', value: { ...rest, skills: skills.found, servers: servers.found }, findings: [...head.findings, ...skills.findings, ...servers.findings, ...hooks] };
}

interface Part<T> {
  readonly found: readonly T[];
  readonly findings: readonly PackageFinding[];
}

/** A part that is not there is no fault. */
const without = (at: string, reason: PackageReason): Part<never> => ({ found: [], findings: reason === 'missing' ? [] : [{ at, reason }] });

async function serversIn(root: string, form: Parameters<typeof readServers>[1]): Promise<Part<PackageServer>> {
  const file = await textOf(root, SERVERS_FILE);
  if ('reason' in file) {
    return without(SERVERS_FILE, file.reason);
  }
  const read = readServers(file.text, form);
  return read.kind === 'refused' ? { found: [], findings: [read.finding] } : { found: read.value, findings: read.findings };
}

async function skillsIn(root: string): Promise<Part<PackageSkill>> {
  const place = await placeOf(root, 'skills', 'folder');
  if ('reason' in place) {
    return without('skills', place.reason);
  }
  const names = await fsp.readdir(place.real).catch(() => null);
  if (names === null) {
    return without('skills', 'unreadable');
  }
  const found: PackageSkill[] = [];
  const findings: PackageFinding[] = [];
  for (const name of names.sort()) {
    const read = await skillAt(root, name);
    if (read !== null && 'reason' in read) {
      findings.push(read);
    } else if (read !== null) {
      found.push(read.skill);
      findings.push(...read.left);
    }
  }
  return { found, findings };
}

/** The skill in one folder of `skills/` with the files beside it, and those that are left out; null: what lies there is no skill. */
async function skillAt(root: string, name: string): Promise<{ readonly skill: PackageSkill; readonly left: readonly PackageFinding[] } | PackageFinding | null> {
  const folder = await placeOf(root, `skills/${name}`, 'folder');
  if ('reason' in folder) {
    return folder.reason === 'form' ? null : { at: `skills/${name}`, reason: folder.reason };
  }
  const at = `skills/${name}/${SKILL_FILE}`;
  const file = await textOf(root, at);
  if ('reason' in file) {
    return file.reason === 'missing' ? null : { at, reason: file.reason };
  }
  if (hidesSigns(name)) {
    return { at: `skills/${name}`, reason: 'hidden-signs' };
  }
  if (parseSkill(at, file.text).line === '') {
    return { at, reason: 'no-description' };
  }
  const { files, left } = await filesBeside(folder.real);
  return { skill: { path: at, text: file.text, ...(files.length === 0 ? {} : { files }) }, left: left.map(({ path: rel, why }) => ({ at: `skills/${name}/${rel}`, reason: why === 'closed' ? 'unreadable' : why })) };
}
