import type { RunningServicePart, ServicePart, ServicePartContext } from '../../../shared/plugin-api/service-part';
import { PART_LIMITS_MS, type PartLimits } from './part-calls';
import type { SharedSettings } from './part-settings';

/** Every limit as short as a spec wants it. */
export const limitsOf = (ms: number): PartLimits => Object.fromEntries(Object.keys(PART_LIMITS_MS).map((call) => [call, ms])) as unknown as PartLimits;

/** Settings in memory. */
export function memorySettings(data: Record<string, unknown> = {}): SharedSettings {
  return {
    get: async <T>(key: string) => data[key] as T | undefined,
    all: async () => ({ ...data }),
    set: async (key, value) => {
      data[key] = value;
    },
    setMany: async (entries) => void Object.assign(data, Object.fromEntries(entries)),
    delete: async (key) => {
      delete data[key];
    },
    secretsReceived: () => false,
    secretReceived: () => false,
  };
}

/** A part that writes down what it is asked, and the context it got. */
export interface FakePart extends ServicePart {
  readonly calls: string[];
  context: ServicePartContext | null;
}

export function fakePart(id: string, calls: string[], over: Partial<RunningServicePart> = {}, about: Partial<ServicePart> = {}): FakePart {
  const told = (what: string) => async (): Promise<void> => void calls.push(`${id}:${what}`);
  const part: FakePart = {
    id,
    apiVersion: 1,
    componentNames: [id],
    calls,
    context: null,
    start: async (context) => {
      part.context = context;
      calls.push(`${id}:start`);
      return {
        components: () => ({ [id]: { state: 'running', detail: null } }),
        keepsAlive: () => null,
        handOver: async (reason) => {
          calls.push(`${id}:handover:${reason ?? 'none'}`);
          return { ok: true };
        },
        endWork: told('end'),
        stop: told('stop'),
        ready: told('ready'),
        ...over,
      };
    },
    ...about,
  };
  return part;
}
