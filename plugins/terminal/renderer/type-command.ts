// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { CheckTypedResult, TypeFailure, TypeRefusal } from '../shared/typed-command';
import { failureTextKey, invokeFailure, type PaneFailure } from './failure-reason';
import type { TerminalPanel } from './terminal-panel';

/** Why a command does not stand at a prompt. */
export type TypeProblem = TypeRefusal | TypeFailure | PaneFailure;

const TEXT_KEYS = {
  empty: 'terminal.type.empty',
  lines: 'terminal.type.lines',
  hidden: 'terminal.type.hidden',
  long: 'terminal.type.long',
  unready_shell: 'terminal.type.unready_shell',
  typed_first: 'terminal.type.typed_first',
  not_ready: 'terminal.type.not_ready',
  ended: 'terminal.type.ended',
} as const;

const textKey = (problem: TypeProblem): (typeof TEXT_KEYS)[keyof typeof TEXT_KEYS] | ReturnType<typeof failureTextKey> =>
  problem in TEXT_KEYS ? TEXT_KEYS[problem as keyof typeof TEXT_KEYS] : failureTextKey(problem as PaneFailure);

/** What another plugin hands over; checked here for its shape and in main for everything else. */
interface TypeRequest {
  readonly command: string;
  readonly cwd: string;
  readonly answer: (refusal: string | null) => void;
}

function requestOf(payload: unknown): TypeRequest {
  const { command, cwd, answer } = (payload ?? {}) as Record<string, unknown>;
  return {
    command: typeof command === 'string' ? command : '',
    cwd: typeof cwd === 'string' ? cwd : '',
    answer: typeof answer === 'function' ? (refusal) => void (answer as TypeRequest['answer'])(refusal) : () => undefined,
  };
}

async function check(api: DreyPluginApi, { command, cwd }: TypeRequest): Promise<CheckTypedResult | { readonly refused: PaneFailure }> {
  try {
    return (await api.backend.invoke('checkTyped', { command, cwd })) as CheckTypedResult;
  } catch (error) {
    return { refused: invokeFailure(error) };
  }
}

/**
 * The two commands other plugins run by id. Both take `{ command, cwd, answer? }` and call `answer` once, with null or
 * with the reason as a sentence:
 * `terminal.canTypeCommand` only asks; `terminal.typeCommand` opens a new terminal in `cwd` with the command at its
 * prompt, not run, and tells the owner itself when that did not work.
 */
export function registerTypeCommand(api: DreyPluginApi, panel: Pick<TerminalPanel, 'typeCommand'>): void {
  api.commands.register({
    id: 'terminal.canTypeCommand',
    label: api.i18n.t('terminal.cmd.can_type_command'),
    hidden: true,
    run: (payload) => {
      const request = requestOf(payload);
      void check(api, request).then((found) => request.answer('refused' in found ? api.i18n.t(textKey(found.refused)) : null));
    },
  });
  const type = async (request: TypeRequest): Promise<void> => {
    const found = await check(api, request);
    const problem = 'refused' in found ? found.refused : await panel.typeCommand(found, request.cwd, request.command);
    const refusal = problem === null ? null : api.i18n.t(textKey(problem));
    if (refusal !== null) {
      api.ui.toast({ text: refusal, kind: 'error' });
    }
    request.answer(refusal);
  };
  api.commands.register({
    id: 'terminal.typeCommand',
    label: api.i18n.t('terminal.cmd.type_command'),
    hidden: true,
    run: (payload) => void type(requestOf(payload)),
  });
}
