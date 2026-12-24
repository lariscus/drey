import { withinLimit } from '../../packages/drey-service/src/part-calls';
import { PLUGIN_PART_LIMITS_MS, type PluginPartCall } from '../../shared/plugin-api';
import type { DreyServicePart } from './service-types';

/** A part that did not answer in time. */
export class PartLateError extends Error {}

/** Drey's calls into the parts of plugins: each has an answer within its limit, so one part that hangs costs the others only that. */
export class PartAsks {
  constructor(private readonly limits: Readonly<Record<PluginPartCall, number>> = PLUGIN_PART_LIMITS_MS) {}

  /** What the part answers; rejects with its error, or with a {@link PartLateError}. */
  async ask<T>({ id }: Pick<DreyServicePart, 'id'>, what: PluginPartCall, call: () => Promise<T> | undefined): Promise<T | undefined> {
    const ms = this.limits[what];
    try {
      return await withinLimit((async () => call())(), ms, () => LATE);
    } catch (error) {
      throw error instanceof Error && error.message === LATE ? new PartLateError(`the part "${id}" did not answer within ${ms / 1000} s (${what})`) : error;
    }
  }
}

const LATE = 'late';
