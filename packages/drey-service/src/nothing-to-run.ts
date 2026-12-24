import type { FailedPart } from './part-start';
import { DailyLogFiles } from './daily-log-files';
import { NodeLogFileSystem } from './node-log-file-system';
import { ServiceLog } from './service-log';

export interface NothingToRun {
  readonly home: string;
  /** Why each part is not there. */
  readonly missing: readonly FailedPart[];
  /** Takes the start with Windows away; null where the system has none. */
  readonly endAutostart: (() => Promise<void>) | null;
  readonly out: (line: string) => void;
}

/**
 * A service without a part has nothing to do and leaves at once. It also stops starting with Windows, or it would come
 * for nothing at each sign-in. The owner's preference stays: the next service with a part registers itself again.
 */
export async function leaveWithNothing({ home, missing, endAutostart, out }: NothingToRun): Promise<void> {
  const log = new ServiceLog({ sink: new DailyLogFiles(home, new NodeLogFileSystem()), mirror: out });
  missing.forEach(({ id, reason }) => log.log('service', `${id} cannot run: ${reason}`, 'error'));
  log.log('service', 'there is no part to run: leaving', 'warn');
  try {
    await endAutostart?.();
  } catch (error) {
    log.log('service', `start with Windows was not switched off: ${String(error)}`, 'warn');
  }
  await log.flush();
}
