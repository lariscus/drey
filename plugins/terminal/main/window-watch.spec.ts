import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { WindowWatch, type WatchedWindow } from './window-watch';

const windowOf = (id: number): EventEmitter & WatchedWindow => Object.assign(new EventEmitter(), { id }) as unknown as EventEmitter & WatchedWindow;

describe('WindowWatch', () => {
  it('tells when the page loads anew, crashes or closes, once per event for a window that asks again', () => {
    const left: [number, boolean][] = [];
    const watch = new WindowWatch((id, closed) => left.push([id, closed]));
    const window = windowOf(3);
    watch.add(window);
    watch.add(window);
    window.emit('did-navigate');
    expect(left).toEqual([[3, false]]);
    window.emit('render-process-gone');
    window.emit('destroyed');
    expect(left).toEqual([[3, false], [3, false], [3, true]]);
  });
});
