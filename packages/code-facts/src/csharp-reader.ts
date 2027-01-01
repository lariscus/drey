import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { inputOf, TOO_LARGE, type ForeignAnswer } from './foreign-answer';

/** What `dotnet.js`, the runtime of .NET as WebAssembly, offers. */
interface DotnetModule {
  readonly dotnet: { create(): Promise<{ getAssemblyExports(name: string): Promise<{ CodeFacts: { Program: { Read(input: string, framework: Uint8Array): string } } }> }> };
}

/** Runs the reader of C# (`readers/csharp`) out of its folder. Its limit of memory is in its project file. */
export async function readCSharp(folder: string, texts: ReadonlyMap<string, string>): Promise<ForeignAnswer> {
  const { dotnet } = (await import(pathToFileURL(`${folder}/_framework/dotnet.js`).href)) as DotnetModule;
  const runtime = await dotnet.create();
  const { Program } = (await runtime.getAssemblyExports('csharp')).CodeFacts;
  try {
    return JSON.parse(Program.Read(inputOf(texts), new Uint8Array(readFileSync(`${folder}/framework.zip`)))) as ForeignAnswer;
  } catch (error) {
    throw /memory/i.test(String(error)) ? new Error(TOO_LARGE) : error;
  }
}
