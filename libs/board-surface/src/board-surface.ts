/**
 * The board core (req-891, ADR-0134): lanes side by side on the content surface, each lane on the chrome colour, the
 * cards one step above it. Framework-free; the renderer hands it to plugins as `api.ui.createBoard`, Mission Control
 * mounts it from here. Types are the SDK's (`shared/plugin-api/board.ts`).
 */
import type { BoardCard, BoardHandle, BoardLane, BoardOptions } from '../../../shared/plugin-api/board';
import { el, type BoardSurfaceDeps } from './board-deps';
import { enableBoardDrag } from './board-drag';
import { LaneView } from './board-lane';
import { createBoardViewState } from './board-view-state';

export function createBoard<T extends BoardCard>(deps: BoardSurfaceDeps, options: BoardOptions<T>): BoardHandle<T> {
  const root = el('div', 'bs-board');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', options.label);
  root.dataset['board'] = options.id;
  const view = createBoardViewState(deps.storage, options.id);
  const lanes = new Map<string, LaneView<T>>();
  let last: readonly BoardLane<T>[] = [];
  let mounted = false;

  const draw = (specs: readonly BoardLane<T>[]): void => {
    last = specs;
    const seen = new Set<string>();
    const nodes: HTMLElement[] = [];
    for (const spec of specs) {
      seen.add(spec.id);
      let lane = lanes.get(spec.id);
      if (lane === undefined) {
        lane = new LaneView<T>({ deps, options, view, relayout: () => draw(last) }, spec);
        lanes.set(spec.id, lane);
      }
      lane.update(spec);
      nodes.push(lane.node);
    }
    for (const [id, lane] of lanes) {
      if (!seen.has(id)) {
        lane.dispose();
        lanes.delete(id);
      }
    }
    root.replaceChildren(...nodes);
    restoreScroll();
  };

  const restoreScroll = (): void => {
    root.scrollLeft = deps.memory.left;
    for (const lane of lanes.values()) {
      lane.restoreScroll();
    }
  };
  root.addEventListener('scroll', () => {
    deps.memory.left = root.scrollLeft;
  });

  const stopDrag = enableBoardDrag(root, (drop) => options.onDrop?.(drop));
  // A board mounted again (a tab or panel shown anew) takes its lanes' scroll positions back once it is in the page.
  const observer =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          if (!mounted && entries.some((entry) => entry.isIntersecting)) {
            mounted = true;
            restoreScroll();
          } else if (entries.every((entry) => !entry.isIntersecting)) {
            mounted = false;
          }
        });
  observer?.observe(root);

  return {
    element: root,
    update: draw,
    dispose: () => {
      stopDrag();
      observer?.disconnect();
      for (const lane of lanes.values()) {
        lane.dispose();
      }
    },
  };
}
