/** What the voice for both languages is started with, and what it says. */
import { spawnVoice, type VoiceChild } from './spawn-voice';

/** All paths are absolute. */
export interface BothFiles {
  readonly program: string;
  /** The model that speaks. */
  readonly talker: string;
  /** The model that turns its codes into sound. */
  readonly codec: string;
  /** The graphics card by its description: its number can be another one tomorrow. */
  readonly device: string;
}

export interface BothSentence {
  readonly text: string;
  readonly language: 'german' | 'english' | 'auto';
  readonly temperature: number;
  readonly seed: number;
  /** The 8,192 bytes of a `.spk` file. They go to the program and into no log. */
  readonly voice: Buffer;
}

/** `loading`: it did not start or not load; `died`, `silent`, `strange`: ended while it spoke; `refused`: it lives on. */
export type BothFailure = 'loading' | 'died' | 'silent' | 'strange' | 'refused';

export type BothResult = { readonly kind: 'said' | 'stopped' } | { readonly kind: 'failed'; readonly why: BothFailure };

export const bothArguments = ({ talker, codec, device }: BothFiles): string[] => ['--model', talker, '--codec', codec, '--device', device];

export const startBoth = (files: BothFiles): VoiceChild => spawnVoice(files.program, bothArguments(files));

export const sameFiles = (a: BothFiles, b: BothFiles): boolean => a.program === b.program && a.talker === b.talker && a.codec === b.codec && a.device === b.device;
