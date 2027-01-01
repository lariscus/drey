import type { IpcRenderer, IpcRendererEvent } from 'electron';

/**
 * A push of main that any number of parts of the window hear, every plugin among them: one listener on the channel,
 * which hands the payload on. Only the payload, never the event (ADR-0001).
 */
export function pushChannel<T>(ipc: Pick<IpcRenderer, 'on'>, channel: string): (listener: (payload: T) => void) => () => void {
  const subscribers = new Set<{ readonly listener: (payload: T) => void }>();
  ipc.on(channel, (_event: IpcRendererEvent, payload: T) => [...subscribers].forEach(({ listener }) => listener(payload)));
  return (listener) => {
    const entry = { listener };
    subscribers.add(entry);
    return () => void subscribers.delete(entry);
  };
}
