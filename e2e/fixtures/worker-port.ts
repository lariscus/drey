/**
 * A loopback port of this Playwright worker's own (milestone 910): the suite runs on several workers
 * at once, and a mock server on a fixed port would meet the same server of a spec in another worker. Each spec
 * keeps its base port (and its env override); the worker's parallel slot (`TEST_PARALLEL_INDEX`, 0 to workers - 1,
 * stable for the worker's life) moves it by `PORT_STRIDE`. The bases in use lie in 4791, 27320-27371 and
 * 41871-41978, each band narrower than the stride, so two specs never meet across workers, and every result stays
 * below Windows' dynamic range (49152 up) for up to 16 workers. Where Playwright only lists the tests (no worker)
 * the slot is 0.
 */
export const PORT_STRIDE = 200;

export function workerPort(base: number): number {
  const slot = Number(process.env['TEST_PARALLEL_INDEX'] ?? '0');
  return base + PORT_STRIDE * (Number.isInteger(slot) && slot > 0 ? slot : 0);
}
