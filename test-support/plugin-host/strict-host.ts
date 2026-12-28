/**
 * The base of the two fake hosts. A spec gives the members its plugin uses; a member nobody gave throws with its name,
 * so a plugin that starts to use another part of the host fails in words instead of on `undefined`.
 */

/** The members of a host a spec gives itself, area by area. */
export type HostParts<T> = {
  readonly [Area in keyof T]?: T[Area] extends (...args: never[]) => unknown ? T[Area] : T[Area] extends object ? Partial<T[Area]> : T[Area];
};

/** One registration or subscription the plugin made and has not taken back. */
export interface Registration {
  /** Area and member: `ui.registerWidget`. */
  readonly member: string;
  readonly args: readonly unknown[];
}

/** Members that hand back more than an undo function; a spec that needs one gives it. */
const WITH_A_HANDLE = new Set(['ui.registerView', 'ui.registerRailItem']);
const REGISTERS = /^(?:register|on[A-Z])/;

type Members = Record<string, unknown>;

/** A host of type `T` from the fake's own parts and those of the spec, which win. */
export function strictHost<T extends object>(own: HostParts<T>, given: HostParts<T>, registered: Registration[]): T {
  const areas = { ...(own as Members) };
  for (const [name, part] of Object.entries(given)) {
    areas[name] = isArea(part) ? { ...(areas[name] as object | undefined), ...part } : part;
  }
  for (const [name, part] of Object.entries(areas)) {
    if (isArea(part)) {
      areas[name] = strictArea(name, part as Members, registered);
    }
  }
  return new Proxy(areas, { get: (target, key) => (isOwn(target, key) ? target[key as string] : strictArea(String(key), {}, registered)) }) as T;
}

const isArea = (part: unknown): part is object => typeof part === 'object' && part !== null;

/** What the language and the test runner ask of any object is answered as on a plain one. */
const isOwn = (target: Members, key: string | symbol): boolean => typeof key === 'symbol' || key in target || key === 'then' || key === 'toJSON';

function strictArea(area: string, part: Members, registered: Registration[]): Members {
  return new Proxy(part, {
    get: (target, key) => {
      if (isOwn(target, key)) {
        return target[key as string];
      }
      const member = `${area}.${String(key)}`;
      if (REGISTERS.test(String(key)) && !WITH_A_HANDLE.has(member)) {
        return (...args: unknown[]) => record({ member, args }, registered);
      }
      throw new Error(`the fake host has no ${member}: give it to the fake, { ${area}: { ${String(key)}: ... } }`);
    },
  });
}

function record(registration: Registration, registered: Registration[]): () => void {
  registered.push(registration);
  return () => {
    const at = registered.indexOf(registration);
    if (at >= 0) {
      registered.splice(at, 1);
    }
  };
}

/** `ctx.config` and `api.settings`: they have the same shape. */
export interface MemorySettings {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
}

/** The settings file of a plugin, in memory; `hold(true)` is another program that holds it, answered as Drey does. */
export function memorySettings(stored: Map<string, unknown>): { readonly settings: MemorySettings; hold(held: boolean): void } {
  const unanswered = new Set<string>();
  let isHeld = false;
  const settings: MemorySettings = {
    get: async <T>(key: string) => {
      if (isHeld) {
        unanswered.add(key);
        return undefined;
      }
      unanswered.delete(key);
      return stored.get(key) as T | undefined;
    },
    set: async (key, value) => {
      if (isHeld) throw new Error('the settings file cannot be read right now, so nothing is saved over it');
      if (unanswered.has(key) && stored.get(key) !== undefined) throw new Error(`"${key}" could not be read before and has a value: read it again first`);
      unanswered.delete(key);
      stored.set(key, value);
    },
  };
  return { settings, hold: (held) => void (isHeld = held) };
}
