/**
 * The built-in deny list (req-611, written as patterns since req-676): what no
 * repository or note read ever shows, whatever a workspace's `deny:` says. In the syntax of
 * `deny-pattern.ts`; a name without a `/` matches at any depth, a matching folder with everything in it.
 * D-303: the one secret list — the union of this list and the read deny list Pia's vault reads used
 * (`shared/read-deny`, req-540), which now asks the same gate.
 */

/** Git's internals and installed dependencies: never shown, but a crew run works with them (D-321). */
export const BUILT_IN_WORK_FOLDERS: readonly string[] = ['.git', 'node_modules'];

/** Folders of keys and credentials — closed to crew runs too (D-321). */
export const BUILT_IN_CREDENTIAL_FOLDERS: readonly string[] = ['.ssh', '.aws', '.gnupg', '.azure', '.kube', '.docker', '.drey-engine'];

/** Git's internals, installed dependencies and credential folders. */
export const BUILT_IN_DENIED_FOLDERS: readonly string[] = [...BUILT_IN_WORK_FOLDERS, ...BUILT_IN_CREDENTIAL_FOLDERS];

/** Files that hold secrets, keys, credentials or tokens. */
export const BUILT_IN_DENIED_SECRETS: readonly string[] = [
  '.npmrc',
  '.pypirc',
  '.netrc',
  '_netrc',
  '.pgpass',
  '.git-credentials',
  '.htpasswd',
  '*token{,s}.{json,txt,yml,yaml}',
  'service-account*.json',
  // `.env`, `.env.local`, `.env.example`, `.envrc`, `.env-local`, `.env_prod`; and `prod.env`.
  '.env*',
  '*.env',
  '*.{pem,key,p12,pfx,jks,keystore,kdbx,gpg,asc,ppk,crt,cer,der}',
  'id_{rsa,dsa,ecdsa,ed25519}',
  'id_{rsa,dsa,ecdsa,ed25519}.pub',
  // Credential and secret files — data files and bare names, not source code that handles credentials.
  'credential{,s}',
  '.credential{,s}',
  '*credential{,s}.{json,yaml,yml,xml,ini,txt,csv,toml,cfg,conf,properties}',
  'secret{,s}',
  '.secret{,s}',
  'secret{,s}.{json,yaml,yml,xml,ini,txt,toml,cfg,conf,properties,env}',
  '*.{secret,secrets,token}',
  // The owner's list of sites the Assistant never reads: it says where his bank is, and no tool may change it.
  'blocked-sites.{txt,made}',
];

/**
 * File names that hold secrets unless they are source code (`credentials.md` and `secrets.prod.json` are
 * refused, `credentials.ts` and `secret.py` stay readable). Matched against the file's own name only, never
 * a folder's: the read deny list judged only the name too.
 */
export const BUILT_IN_DENIED_SECRET_NAMES: readonly string[] = ['credentials.*', '.credentials.*', 'secret{,s}.*', '.secret{,s}.*'];

/** Extensions of source code: a name of {@link BUILT_IN_DENIED_SECRET_NAMES} with one of these stays readable. */
export const SOURCE_CODE_EXTENSIONS: ReadonlySet<string> = new Set([
  'ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'groovy',
  'cs', 'fs', 'vb', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'm', 'mm', 'swift', 'php', 'pl', 'pm', 'lua', 'r', 'dart',
  'ex', 'exs', 'erl', 'clj', 'hs', 'ml', 'vue', 'svelte', 'astro', 'css', 'scss', 'sass', 'less', 'html', 'htm',
  'sh', 'bash', 'zsh', 'ps1', 'psm1', 'bat', 'cmd', 'sql',
]);
