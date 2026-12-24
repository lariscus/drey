import type { Ability } from './facts';

/** What a call does, by its text alone: names every program has, and those a class got handed in. */
const CALLS: readonly (readonly [RegExp, Ability])[] = [
  [/^(fetch|(globalThis|window|self|net)\.fetch|session\.\w+\.fetch|undici\.\w+|XMLHttpRequest|(window\.)?navigator\.sendBeacon)$/, 'fetch'],
  [/^(https?|http2)\.(request|get|connect)$/, 'http'],
  [/^((net|tls)\.(connect|createConnection)|WebSocket|EventSource)$/, 'socket'],
  [/^((https?|http2|net|tls)\.create(Secure)?Server|WebSocketServer)$/, 'listen'],
  [/(^|\.)openExternal$/, 'browser'],
  [/^(child_process\.|cp\.)?(spawn|execFile|exec|fork|spawnSync|execFileSync|execSync)$/, 'process'],
  [/(^|\.)(writeFile|appendFile|createWriteStream|writeFileSync|appendFileSync|atomicWriteFile\w*|atomicWrite\w*)$/, 'write'],
];
const WATCHING = /(^|\.)(watch|watchFile)$/;

/** What an imported name can do, whether it is called here or handed on (`promisify(execFile)`). A module that is handed on whole can do all of it. */
const IMPORTED: readonly (readonly [RegExp, Ability])[] = [
  [/^((axios|got|ky|node-fetch|cross-fetch|superagent|undici)(\.|$)|electron\.net\.)/, 'fetch'],
  [/^(https?|http2)(\.(request|get|connect)(\.|$)|$)/, 'http'],
  [/^((net|tls|dgram)(\.(connect|createConnection|createSocket)(\.|$)|$)|ws(\.WebSocket)?$|socket\.io-client)/, 'socket'],
  [/^((https?|http2|net|tls)\.create(Secure)?Server|ws\.(WebSocketServer|Server)|socket\.io\.Server|express$|fastify$)/, 'listen'],
  [/^electron\.shell\.open(External|Path)/, 'browser'],
  [/^(child_process(\.(spawn|execFile|exec|fork|spawnSync|execFileSync|execSync)(\.|$)|$)|(execa|cross-spawn|shelljs|zx|node-pty)(\.|$))/, 'process'],
  [/^(fs\.(promises\.)?(writeFile|appendFile|createWriteStream|writeFileSync|appendFileSync)|fs-extra\.(write|output)\w+)(\.|$)/, 'write'],
  [/^(fs\.(promises\.)?(watch|watchFile)(\.|$)|chokidar(\.|$))/, 'watch'],
];

const fitting = (patterns: readonly (readonly [RegExp, Ability])[], name: string): Ability[] => patterns.filter(([pattern]) => pattern.test(name)).map(([, ability]) => ability);

/** What the code `text` can do because it calls `name`. */
export function calledAbilities(name: string, text: string): Ability[] {
  const watches = WATCHING.test(name) && /(node:|['"])fs['"/]|chokidar/.test(text) && !/this\.watch$/.test(name);
  return [...fitting(CALLS, name), ...(watches ? ['watch' as const] : [])];
}

/** What code can do that has the name of another module: `child_process.execFile`. */
export const importedAbilities = (name: string): Ability[] => fitting(IMPORTED, name);
