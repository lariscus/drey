import type { Injector } from '@angular/core';
import type { ChangeReportDeps } from '@cards/change-report';
import type { CommentsHere } from '../../../shared/plugin-api/renderer';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { CommentLists } from '../comments/documents';

/** Draws a report, or one of its pages, with the comments of a list; without one exactly as `make` draws it. */
export function withComments<T extends { readonly element: HTMLElement; dispose(): void }>(
  injector: Injector,
  here: Pick<CommentsHere, 'list' | 'part'> | undefined,
  deps: ChangeReportDeps,
  make: (deps: ChangeReportDeps) => T,
): T {
  if (here === undefined) {
    return make(deps);
  }
  const { port, at, dispose } = injector.get(CommentLists).tieReport(here);
  const handle = make({ ...deps, comments: port });
  at(handle.element);
  const own = handle.dispose.bind(handle);
  handle.dispose = () => {
    dispose();
    own();
  };
  return handle;
}
