/** The thread that unpacks: it takes more than a minute, and the main process goes on meanwhile. */
import { parentPort, workerData } from 'node:worker_threads';
import type { UnpackTask, UnpackWord } from './unpack-thread';
import { unpack } from './unpack';

const { archive, from, folder } = workerData as UnpackTask;
const tell = (word: UnpackWord): void => parentPort?.postMessage(word);

void unpack(archive, from, folder, (wrote) => tell({ wrote })).then(
  () => tell({ end: null }),
  (error: NodeJS.ErrnoException) => tell({ end: { message: error.message, ...(error.code === undefined ? {} : { code: error.code }) } }),
);
