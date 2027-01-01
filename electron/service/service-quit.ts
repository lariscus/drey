// i18n: catalog
import type { AskOptions } from '../../shared/plugin-api';
import type { MessageKey } from '../../shared/i18n';
import type { PartWork, QuitWork } from './part-words';
import { messageOf, type Log } from './service-types';

export interface ServiceQuitDeps {
  /** Whether the service outlives Drey (`service.enabled`). */
  readonly outlives: () => Promise<boolean>;
  /** Keeps the service on after Drey; the answer is why that is not stored, null when it is. */
  readonly keepOn: () => Promise<string | null>;
  /** The work of the parts: what runs, and what would start next. */
  readonly work: () => Promise<QuitWork>;
  readonly endWork: () => Promise<void>;
  /** What this Drey has in the service beside that work ends. */
  readonly endIdle: () => Promise<void>;
  /** The service ends with Drey. */
  readonly leave: () => void;
  readonly ask: (options: AskOptions & { readonly preferred: number }) => Promise<number>;
  readonly t: (key: MessageKey, params?: Record<string, string | number>) => string;
  readonly log: Log;
}

const [KEEP, STOP, CANCEL] = [0, 1, 2];

/**
 * What becomes of Drey Service when Drey quits. With nothing running and nothing about to start it ends too, whatever
 * its setting says. Otherwise the owner keeps it running, ends it with its work, or stays. True lets Drey quit.
 */
export function serviceQuitGuard(deps: ServiceQuitDeps): () => Promise<boolean> {
  const said = ({ words, other }: PartWork, key: MessageKey): readonly string[] => [...words, ...(other === 0 ? [] : [deps.t(key, { count: other })])];

  const keep = async (count: number): Promise<void> => {
    if (await deps.outlives().catch(() => false)) {
      return;
    }
    const error = await deps.keepOn().catch(messageOf);
    if (error === null) {
      deps.log(`the background service was switched on at quit: ${count} live run(s) keep running`);
    } else {
      deps.log(`the background service was not switched on at quit: ${error}`, 'warn');
    }
  };

  return async () => {
    const work = await deps.work().catch(() => null);
    if (work === null) {
      return true;
    }
    if (work.count + work.waiting.count === 0) {
      await deps.endIdle();
      // A part that could not say may have work: the service decides by its own rule then.
      if (work.sure) {
        deps.leave();
      }
      return true;
    }
    const answer = await deps.ask({
      kind: 'question',
      message: [...said(work, 'service_quit.message'), ...said(work.waiting, 'service_quit.waiting')].join(' '),
      detail: deps.t('service_quit.detail'),
      buttons: [deps.t('service_quit.keep'), deps.t('service_quit.stop'), deps.t('service_quit.cancel')],
      cancel: CANCEL,
      preferred: STOP,
    });
    if (answer === KEEP) {
      await keep(work.count);
      return true;
    }
    if (answer !== STOP) {
      return false;
    }
    await deps.endWork();
    deps.leave();
    deps.log(`stopped ${work.count} live run(s) at quit, Drey Service ends with Drey`);
    return true;
  };
}
