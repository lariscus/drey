/** The graphics cards as drey-voice sees them. */
import { spawnVoice, type VoiceChild } from './spawn-voice';

export interface VoiceDevice {
  readonly name: string;
  readonly description: string;
  /** `shared`: a graphics chip without memory of its own. */
  readonly type: 'gpu' | 'shared' | 'cpu' | 'other';
  /** Bytes. */
  readonly total: number;
  readonly free: number;
}

const TYPES: readonly string[] = ['gpu', 'shared', 'cpu', 'other'] satisfies VoiceDevice['type'][];
const LONGEST = 64 * 1024;
/** A virus scanner reads the program first. */
const LIST_MS = 60_000;

function isDevice(value: unknown): value is VoiceDevice {
  const { name, description, type, total, free } = (value ?? {}) as Partial<Record<keyof VoiceDevice, unknown>>;
  return typeof name === 'string' && typeof description === 'string' && typeof type === 'string' && TYPES.includes(type) && Number.isSafeInteger(total) && Number.isSafeInteger(free);
}

function readDevices(text: string): readonly VoiceDevice[] | null {
  try {
    const { devices } = (JSON.parse(text) ?? {}) as { devices?: unknown };
    return Array.isArray(devices) && devices.every(isDevice) ? devices : null;
  } catch {
    return null;
  }
}

/** Null: the program does not start, hangs or answers something else. */
export function listDevices(program: string, start: (program: string, args: readonly string[]) => VoiceChild = spawnVoice, limitMs = LIST_MS): Promise<readonly VoiceDevice[] | null> {
  return new Promise((resolve) => {
    let child: VoiceChild;
    try {
      child = start(program, ['--list']);
    } catch {
      resolve(null);
      return;
    }
    let text = '';
    const late = setTimeout(() => give(null), limitMs);
    const give = (devices: readonly VoiceDevice[] | null): void => {
      clearTimeout(late);
      child.stdout.destroy();
      child.kill();
      resolve(devices);
    };
    child.stdin.on('error', () => undefined);
    child.on('error', () => give(null));
    child.stdout.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
      if (text.length > LONGEST) {
        give(null);
      }
    });
    child.stdout.once('end', () => give(readDevices(text)));
  });
}
