import { EventEmitter } from 'node:events';
import type { IpcRenderer } from 'electron';
import { expect, it } from 'vitest';
import { pushChannel } from './push-channel';

it('holds one listener on the channel for all who hear it, and each leaves by itself', () => {
  const ipc = new EventEmitter();
  const onPush = pushChannel<string>(ipc as unknown as IpcRenderer, 'push');
  const heard: string[] = [];
  const offs = Array.from({ length: 12 }, (_, at) => onPush((payload) => heard.push(`${at}:${payload}`)));
  expect(ipc.listenerCount('push')).toBe(1);

  offs.slice(1).forEach((off) => off());
  ipc.emit('push', {}, 'a');
  expect(heard).toEqual(['0:a']);
});
