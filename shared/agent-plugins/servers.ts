import { isLoopbackHost } from '../config/local-endpoint';
import { refused, type PackageFinding, type PackageReason, type PackageServer, type Reading } from './form';
import { formVersionOf, isObject, isText, isTextMap, jsonObject, type FormVersion, type Json } from './manifest';

export const SERVERS_FILE = 'mcp.json';

const FIELDS: Readonly<Record<'stdio' | 'streamable-http', readonly string[]>> = {
  stdio: ['type', 'command', 'args', 'env', 'cwd', 'extensions'],
  'streamable-http': ['type', 'url', 'headers', 'extensions'],
};

/** A name PATH is searched for, or a file of the package. */
const COMMAND = /^(?:\.\/)?[^\s\\/:]+$|^\.\/[^\s\\:]+$/;
const FOLDER = /^(?:\.|\$\{PLUGIN_(?:ROOT|DATA)\})(?:\/[^\\]*)?$/;
const climbs = (path: string): boolean => path.split('/').includes('..');
/** What a page that shows the entry would not show: control characters and signs that turn the direction. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u;

/** The entries of an `mcp.json` whose package is of the version `form`. A broken one is named and left out. */
export function readServers(text: string, form: FormVersion): Reading<readonly PackageServer[]> {
  const source = jsonObject(text);
  if (source === null || !isObject(source['mcpServers'])) {
    return refused(SERVERS_FILE, 'form');
  }
  if (formVersionOf(source['$schema'], 'mcp') !== form) {
    return refused(`${SERVERS_FILE}: $schema`, 'version');
  }
  const servers: PackageServer[] = [];
  const findings: PackageFinding[] = Object.keys(source).filter((field) => !['$schema', 'mcpServers', 'extensions'].includes(field)).map((field) => ({ at: `${SERVERS_FILE}: ${field}`, reason: 'unknown-field' }));
  for (const [name, entry] of Object.entries(source['mcpServers']).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const read = readEntry(name, entry);
    if ('reason' in read) {
      findings.push({ at: `${SERVERS_FILE}: ${name}${read.field === '' ? '' : `.${read.field}`}`, reason: read.reason });
    } else {
      servers.push(read);
    }
  }
  return { kind: 'read', value: servers, findings };
}

interface Broken {
  readonly field: string;
  readonly reason: PackageReason;
}

const broken = (field: string, reason: PackageReason = 'form'): Broken => ({ field, reason });

function readEntry(name: string, entry: unknown): PackageServer | Broken {
  if (!isObject(entry) || name.trim() === '') {
    return broken('');
  }
  const { type } = entry;
  if (type !== 'stdio' && type !== 'streamable-http') {
    return broken('type', type === undefined ? 'form' : 'transport');
  }
  const unknown = Object.keys(entry).find((field) => !FIELDS[type].includes(field));
  if (unknown !== undefined) {
    return broken(unknown, 'unknown-field');
  }
  if (entry['extensions'] !== undefined && !isObject(entry['extensions'])) {
    return broken('extensions');
  }
  const server = type === 'stdio' ? readProgram(name, entry) : readAddress(name, entry);
  return 'reason' in server || !signsHidden(server) ? server : broken('', 'hidden-signs');
}

function readProgram(name: string, { command, args = [], env = {}, cwd = '${PLUGIN_ROOT}' }: Json): PackageServer | Broken {
  if (!isText(command) || !COMMAND.test(command) || climbs(command)) {
    return broken('command');
  }
  if (!Array.isArray(args) || !args.every(isText)) {
    return broken('args');
  }
  if (!isTextMap(env) || 'PLUGIN_ROOT' in env || 'PLUGIN_DATA' in env) {
    return broken('env');
  }
  return !isText(cwd) || !FOLDER.test(cwd) || climbs(cwd) ? broken('cwd') : { name, kind: 'stdio', command, args, env, cwd };
}

function readAddress(name: string, { url, headers = {} }: Json): PackageServer | Broken {
  if (!isText(url) || !URL.canParse(url)) {
    return broken('url');
  }
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && !(protocol === 'http:' && isLoopbackHost(hostname))) {
    return broken('url');
  }
  return isTextMap(headers) ? { name, kind: 'http', url, headers } : broken('headers');
}

/** Whether anything in the entry is not to be seen where it is shown. */
const signsHidden = (server: PackageServer): boolean => {
  const texts = (value: unknown): readonly string[] => (isText(value) ? [value] : Array.isArray(value) ? value.flatMap(texts) : isObject(value) ? Object.entries(value).flat().flatMap(texts) : []);
  return texts(server).some((text) => HIDDEN.test(text));
};

/** Puts the two folders in where an entry names them: once, so that a folder's own name is not read again. */
export const withFolders = (text: string, { root, data }: { readonly root: string; readonly data: string }): string => text.replace(/\$\{PLUGIN_(ROOT|DATA)\}/g, (_, which: string) => (which === 'ROOT' ? root : data));
