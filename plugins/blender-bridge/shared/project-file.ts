/**
 * The Blender project file `.drey/blender.md` (req-638, brief §3): Markdown
 * with a flat YAML head that a person and a model both read. Everything
 * project-specific lives here, never in the plugin. Without the file every
 * field has its default.
 *
 * The head is read by a small parser of the subset the file uses (`project-head.ts`). Pure.
 */

import { parseHead, type Value } from './project-head';

export type PropType = 'bool' | 'int' | 'float' | 'enum';

export interface PropSchema {
  readonly name: string;
  readonly type: PropType | null;
  readonly label: string | null;
  readonly description: string | null;
  /** Enum choices the file names; empty when it names none. */
  readonly values: readonly string[];
}

export interface ProjectFile {
  readonly blend: string | null;
  readonly scene: string | null;
  /** A glob of the project scripts, e.g. `build_*.py`. */
  readonly scripts: string | null;
  /** `scripts`: changes go into the scripts; `live`: Pia may change the scene directly. */
  readonly persist: 'scripts' | 'live';
  readonly props: readonly PropSchema[];
  readonly proof: { readonly camera: string | null; readonly width: number; readonly height: number; readonly out: string };
  /** A Blender program for this project, overriding Settings. */
  readonly blender: string | null;
  readonly host: string | null;
  readonly port: number | null;
  /** The text under the head: project context for Pia and the workers. */
  readonly body: string;
}

export const PROJECT_FILE_PATH = '.drey/blender.md';

export const DEFAULT_PROJECT: ProjectFile = {
  blend: null,
  scene: null,
  scripts: null,
  persist: 'scripts',
  props: [],
  proof: { camera: null, width: 1920, height: 1080, out: 'proof/' },
  blender: null,
  host: null,
  port: null,
  body: '',
};

const str = (v: Value | undefined): string | null => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' ? String(v) : null);

function propsOf(value: Value | undefined): PropSchema[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value).map(([name, raw]) => {
    const spec = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
    const type = str(spec['type']);
    const values = Array.isArray(spec['values']) ? spec['values'].map((v) => String(v)) : [];
    return {
      name,
      type: type === 'bool' || type === 'int' || type === 'float' || type === 'enum' ? type : null,
      label: str(spec['label']),
      description: str(spec['description']),
      values,
    };
  });
}

function proofOf(value: Value | undefined): ProjectFile['proof'] {
  const spec = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const res = /^(\d{2,5})\s*[x×]\s*(\d{2,5})$/.exec(str(spec['res']) ?? '');
  return {
    camera: str(spec['camera']),
    width: res !== null ? Number(res[1]) : DEFAULT_PROJECT.proof.width,
    height: res !== null ? Number(res[2]) : DEFAULT_PROJECT.proof.height,
    out: str(spec['out']) ?? DEFAULT_PROJECT.proof.out,
  };
}

export function parseProjectFile(text: string): ProjectFile {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (match === null) {
    return { ...DEFAULT_PROJECT, body: text.trim() };
  }
  const head = parseHead(match[1]);
  const port = head['port'];
  return {
    blend: str(head['blend']),
    scene: str(head['scene']),
    scripts: str(head['scripts']),
    persist: head['persist'] === 'live' ? 'live' : 'scripts',
    props: propsOf(head['props']),
    proof: proofOf(head['proof']),
    blender: str(head['blender']),
    host: str(head['host']),
    port: typeof port === 'number' && port > 0 && port < 65536 ? port : null,
    body: match[2].trim(),
  };
}

/** A new project file from what the open Blender reports (the Settings button). The body is left for the owner. */
export function projectFileFrom(blend: string | null, scene: string | null, props: readonly { readonly name: string; readonly type: PropType }[]): string {
  const q = (s: string): string => (/^[A-Za-z_][\w./-]*$/.test(s) && !/^(true|false|null)$/.test(s) ? s : JSON.stringify(s));
  const lines = ['---'];
  if (blend !== null) {
    lines.push(`blend: ${q(blend)}`);
  }
  if (scene !== null) {
    lines.push(`scene: ${q(scene)}`);
  }
  lines.push('persist: scripts');
  if (props.length > 0) {
    lines.push('props:');
    for (const prop of props) {
      lines.push(`  ${q(prop.name)}: { type: ${prop.type} }`);
    }
  }
  lines.push('proof: { res: 1920x1080, out: proof/ }', '---', '');
  return lines.join('\n');
}
