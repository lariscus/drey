/**
 * An address that may leave the machine for the browser (req-808): `http` or `https`, nothing else.
 * The SDK's `links.openExternal` and the transcript's addresses on the web read it here; the main process
 * guards its own door a second time (`electron/ipc/app-handlers.ts`).
 */
export const isHttpAddress = (url: string): boolean => /^https?:\/\/\S+$/i.test(url.trim());
