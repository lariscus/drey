/** Why an installation ended, in the words of the page. */
import path from 'node:path';
import type { InstallFault } from '../shared/voice-setup';
import { LoadError } from '../../../shared/node/file-loader';
import type { ListedFile } from './voice-list';

/** A little more than the files, for what the disk needs beside them. */
export const SPARE = 3_000_000;
const NO_SPACE: readonly unknown[] = ['ENOSPC', 'EDQUOT'];

/** What is wrong with the program and not with one language. */
export type ProgramFault = Extract<InstallFault, { readonly kind: 'blocked' | 'exchanged' | 'missing' }>;
export const ofProgram = (fault: InstallFault | null): fault is ProgramFault => fault !== null && ['blocked', 'exchanged', 'missing'].includes(fault.kind);

/** Every file is loaded, but the program was not started or did not start. */
export class Refused extends Error {
  constructor(readonly fault: ProgramFault) {
    super(`the program: ${fault.kind}`);
  }
}

export class NoRoom extends Error {
  constructor(
    readonly there: number,
    readonly needed: number,
  ) {
    super(`${there} bytes are free, ${needed} are needed`);
  }
}

/** `room`: what is free, and what the rest needs. null: nothing the page has words for. */
export async function faultOf(error: unknown, root: string, room: () => Promise<{ readonly free: number; readonly needed: number }>): Promise<InstallFault | null> {
  if (error instanceof LoadError) {
    const host = new URL(error.file.url).hostname;
    return error.kind === 'wrong' ? { kind: 'wrong', file: (error.file as ListedFile).kind } : { kind: error.kind === 'refused' ? 'refused' : 'unreachable', host };
  }
  if (error instanceof Refused) {
    return error.fault;
  }
  const drive = path.parse(root).root.replace(/[:\\/]+$/, '');
  if (error instanceof NoRoom) {
    return { kind: 'space', drive, free: error.there, needed: error.needed };
  }
  return NO_SPACE.includes((error as NodeJS.ErrnoException).code) ? { kind: 'space', drive, ...(await room()) } : null;
}
