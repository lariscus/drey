import { buildStamp, isOlderBuild, isStaleService, parseStamp } from '../../packages/drey-service/src/build-stamp';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { HandoverReason } from '../../shared/plugin-api';
import { missingIn, type DreyServicePart } from './service-types';

/** What a start does with a running service: null = it uses it. */
export type Retirement = { readonly reason: HandoverReason; readonly why: string } | null;

/** The parts in the one order the command line and the stamp share. */
export const inOrder = (parts: readonly DreyServicePart[]): readonly DreyServicePart[] => [...parts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Whether this Drey uses a running service or has it hand over to one of its own build. The stamp covers the shell
 * and every part, so a new part alone is a new build.
 *
 * A part this Drey does not have is another Drey's, or a plugin's the owner removed. Nothing says which, so the use
 * decides: while the service is needed (`ServiceHome.needed`) such a part keeps it from being replaced, unless it did
 * not start, for then nobody loses it. A service nobody needs makes way for one with the parts there are.
 *
 * Work never goes to older code: a newer service that is needed stays also when it lacks a part of this Drey.
 */
export class ServiceBuild {
  constructor(
    /** The built entry of the service. */
    private readonly entry: string,
    private readonly env: Readonly<Record<string, string | undefined>> = process.env,
  ) {}

  /** The stamp a service of this Drey would have with these parts; null when a file cannot be read. */
  stamp(parts: readonly DreyServicePart[]): Promise<string | null> {
    const code = inOrder(parts).flatMap(({ entry, stamped }) => (entry === null ? [] : [{ entry, folders: stamped ?? [], ofPlugin: true as const }]));
    return buildStamp([{ entry: this.entry }, ...code]).catch(() => null);
  }

  /** Whether a Drey whose service is the code `next` would go on with this service: it is of this Drey's build, and `next` is the same code. */
  async isUnchangedBy(service: ServiceLock, next: string | null, parts: readonly DreyServicePart[]): Promise<boolean> {
    const [shell, own] = await Promise.all([this.stamp([]), this.stamp(parts)]);
    return next !== null && shell !== null && own !== null && typeof service.build === 'string' && parseStamp(shell).hash === next && parseStamp(service.build).hash === parseStamp(own).hash;
  }

  /** Whether the service is of a newer build than this Drey's with these parts. */
  async isNewer(service: ServiceLock, parts: readonly DreyServicePart[]): Promise<boolean> {
    const own = await this.stamp(parts);
    return own !== null && typeof service.build === 'string' && isOlderBuild(own, service.build);
  }

  async retirement(service: ServiceLock, parts: readonly DreyServicePart[], needed: () => Promise<boolean>): Promise<Retirement> {
    // A build of the live home uses every running service: its launcher alone decides when the service changes.
    if ((this.env['DREY_LIVE_HOME'] ?? '') !== '') {
      return null;
    }
    const strange = (service.parts ?? []).filter((id) => !parts.some((part) => part.id === id));
    if (strange[0] !== undefined && !(await needed())) {
      return { reason: 'restart', why: `runs with the part "${strange[0]}", which no plugin here has` };
    }
    if (strange.some((id) => missingIn(service, id) === null)) {
      return null;
    }
    const missing = parts.find(({ id }) => missingIn(service, id) !== null);
    if (missing !== undefined) {
      if ((await this.isNewer(service, parts)) && (await needed())) {
        return null;
      }
      return { reason: 'restart', why: `runs without the part "${missing.id}"` };
    }
    return isStaleService(service.build, await this.stamp(parts)) ? { reason: 'newer-build', why: 'predates this build' } : null;
  }
}
