// i18n: catalog
/**
 * req-684: the desk's half of the Assistant's `build` tool. Main sends the call (`chat:build`: a note or a
 * plain order); the work is the base's hand-over seam (SDK 1.113, 1.116) — the tickets plugin's very Build,
 * the bar's action — and its outcome goes back (`chat:buildResult`) for the model's sentence and the
 * transcript's line. Nothing is asked here: the analysis changes nothing.
 */
import type { DreyPluginApi, HandOverOutcome } from '../../../shared/plugin-api/renderer';

type BuildApi = Pick<DreyPluginApi, 'backend' | 'i18n'> & {
  readonly editor: Pick<DreyPluginApi['editor'], 'handOverAction' | 'handOverOrder'>;
  readonly vault: Pick<DreyPluginApi['vault'], 'listVaults'>;
};

/** What goes back to main: the analysis' ticket, or the sentence that says why nothing started. */
export type BuildAnswer = { readonly ok: true; readonly ticket: string; readonly started: boolean } | { readonly ok: false; readonly sentence: string };

const answerOf = (outcome: HandOverOutcome): BuildAnswer => (outcome.ok ? { ok: true, ticket: outcome.ref, started: outcome.started } : { ok: false, sentence: outcome.sentence });

async function buildNote(api: BuildApi, vaultId: string | null, path: string): Promise<BuildAnswer> {
  const vault = vaultId ?? (await api.vault.listVaults()).find((v) => v.active === true)?.id ?? null;
  const answer = vault === null ? null : await api.editor.handOverAction(vault, path).catch(() => null);
  if (answer === null) {
    return { ok: false, sentence: api.i18n.t('assistant.build.no_note', { note: path }) };
  }
  if (answer.kind === 'refused') {
    return { ok: false, sentence: answer.sentence };
  }
  const outcome = await answer.run();
  // No outcome: the action said it itself (the bar's own button), or a build of this note is on its way already.
  return outcome === undefined || outcome === null ? { ok: false, sentence: api.i18n.t('assistant.build.under_way', { note: path }) } : answerOf(outcome);
}

/** Runs one `chat:build` call and answers it, one it cannot read as well: the turn waits. A payload without an id is dropped. */
export async function answerBuildCall(api: BuildApi, data: unknown): Promise<void> {
  const call = (data ?? {}) as { id?: unknown; request?: { kind?: unknown; vaultId?: unknown; path?: unknown; text?: unknown } };
  const request = call.request;
  if (typeof call.id !== 'string') {
    return;
  }
  let outcome: BuildAnswer;
  try {
    if (request?.kind === 'note' && typeof request.path === 'string') {
      outcome = await buildNote(api, typeof request.vaultId === 'string' ? request.vaultId : null, request.path);
    } else if (request?.kind === 'order' && typeof request.text === 'string') {
      const taken = await api.editor.handOverOrder(request.text);
      outcome = taken === null ? { ok: false, sentence: api.i18n.t('assistant.build.no_orders') } : answerOf(taken);
    } else {
      outcome = { ok: false, sentence: api.i18n.t('assistant.build.unreadable') };
    }
  } catch (error) {
    outcome = { ok: false, sentence: error instanceof Error ? error.message : String(error) };
  }
  await api.backend.invoke('chat:buildResult', { id: call.id, outcome });
}
