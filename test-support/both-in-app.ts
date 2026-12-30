/**
 * The voice for both languages in the running app: its list, its two hosts, its program and what Windows says of the
 * graphics card are put into the main process from outside, as Drey itself has no way to another of them.
 */
import type { ElectronApplication } from '@playwright/test';
import type { BothList } from '../plugins/voice/main/both/both-list';
import type { VoiceList } from '../plugins/voice/main/voice-list';

export interface InApp {
  /** Of the server that answers for every host. */
  readonly port: number;
  readonly both: BothList;
  readonly voices?: VoiceList;
  /** The script Node runs when Drey starts `drey-voice.exe`. */
  readonly script: string;
  readonly node: string;
  /** Null: a computer without one. */
  readonly card: { readonly name: string; readonly memory: number } | null;
}

export const putIntoApp = (app: ElectronApplication, inApp: InApp): Promise<void> =>
  app.evaluate(({ net }, { port, both, voices, script, node, card }) => {
    const { request } = net;
    net.request = ((options: { url: string }) => {
      const { protocol, hostname, pathname } = new URL(options.url);
      return request.call(net, protocol === 'https:' ? { ...options, url: `http://127.0.0.1:${port}/${hostname}${pathname}` } : options);
    }) as typeof net.request;
    const { _cache: loaded } = process.getBuiltinModule('node:module') as unknown as { _cache: Record<string, { exports: Record<string, object> }> };
    const replace = (file: RegExp, name: string, list: object): void => void Object.assign(loaded[Object.keys(loaded).find((one) => file.test(one))!]!.exports[name]!, list);
    replace(/voice[\\/]main[\\/]both[\\/]both-list\.js$/, 'BOTH_LIST', both);
    if (voices !== undefined) {
      replace(/voice[\\/]main[\\/]voice-list\.js$/, 'VOICE_LIST', voices);
    }
    // The graphics cards are looked up once, when Drey starts: here they are looked up again.
    const { prototype } = loaded[Object.keys(loaded).find((one) => /voice[\\/]main[\\/]both[\\/]both-reader\.js$/.test(one))!]!.exports['BothReader'] as unknown as { prototype: { check: unknown; setup(): unknown } };
    const { setup } = prototype;
    prototype.setup = function () {
      this.check = null;
      prototype.setup = setup;
      return this.setup();
    };
    const programs = process.getBuiltinModule('node:child_process') as unknown as Record<'spawn' | 'execFile', (program: string, args: string[], ...rest: unknown[]) => unknown>;
    const { spawn, execFile } = programs;
    programs.spawn = (program, args, ...rest) => (program.endsWith('drey-voice.exe') ? spawn(node, [script, ...args], ...rest) : spawn(program, args, ...rest));
    const values: Record<string, string> = card === null ? {} : { 'DriverDesc': `REG_SZ    ${card.name}`, 'MatchingDeviceId': 'REG_SZ    pci\\ven_10de&dev_2786', 'HardwareInformation.qwMemorySize': `REG_QWORD    0x${card.memory.toString(16)}` };
    programs.execFile = (program, args, ...rest) => {
      if (!program.endsWith('reg.exe')) {
        return execFile(program, args, ...rest);
      }
      const name = args.at(-1)!;
      return (rest.at(-1) as (error: null, out: string) => void)(null, values[name] === undefined ? 'End of search: 0 match(es) found.\r\n' : `HKEY_LOCAL_MACHINE\\Class\\0000\r\n    ${name}    ${values[name]}\r\n`);
    };
  }, inApp);
