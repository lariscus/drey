/**
 * The page's half of working with a page for the Assistant (ADR-0189), in the isolated world of `reading.ts`: the
 * page's scripts see neither it nor what it says. It changes something only after the main process decided that it may.
 */
import { drawn, fill, guard, holds, mark, place, pressed } from './parts/acting.js';
import { listControls } from './parts/controls.js';
import { frameUse } from './parts/frame-use.js';

const dreyUsing = { list: listControls, fill, holds, place, guard, drawn, pressed, mark, frameUse };

(globalThis as unknown as { dreyUsing: typeof dreyUsing }).dreyUsing = dreyUsing;
