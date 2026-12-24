/** Entry of the thread that runs regular expressions of a search: `PatternRunner` starts it, and ends it when one does not come back. */
import { parentPort } from 'node:worker_threads';
import { matchingLines } from '../../shared/note-search';
import { replaceInNote, type SearchableSection } from '../../shared/section-search';
import type { PatternCall, PatternResponse } from './pattern-worker-protocol';
import { pageOf } from './section-pages';

const known = new Map<number, readonly SearchableSection[]>();

function answer(call: PatternCall): PatternResponse {
  if (call.op === 'replace') {
    return { ok: true, result: replaceInNote(call.path, call.text, call.query, call.replacement) };
  }
  if (call.op === 'lines') {
    return { ok: true, result: matchingLines(call.text, new RegExp(call.source, call.flags)) };
  }
  for (const { key, records } of call.files) {
    if (records !== undefined) {
      known.set(key, records);
    }
  }
  const files = call.files.map(({ key, vaultId, path }) => ({ vaultId, path, records: known.get(key) ?? [] }));
  return { ok: true, result: pageOf(files, call.query, call.bounds) };
}

parentPort?.on('message', (call: PatternCall) => {
  let response: PatternResponse;
  try {
    response = answer(call);
  } catch (error) {
    response = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  parentPort!.postMessage(response);
});
