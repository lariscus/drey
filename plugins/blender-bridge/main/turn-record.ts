/**
 * The manifest of each model call of the Blender conversation, as the Assistant writes one per turn: what the prompt
 * was made of, the tools, the usage and the cost. A picture a tool made leads to one more call with a prompt of its
 * own, so a message can leave several. The conversation itself lives in memory only; all of them share one file.
 */
import { calledToolsOf, manifestFor, manifestUsageOf, type AssemblyManifest, type LlmChatResult, type TurnManifest } from '../../../shared/llm';

/** The name the calls are kept and counted under, in place of a chat note's path. */
export const BLENDER_CONVERSATION = 'blender';
/** Stands for the vault while none is open: the call was made and paid for all the same. */
export const NO_VAULT = 'no-vault';

/** The connection a call routes to, as Settings hold it. */
export interface CallConnection {
  readonly provider: string;
  readonly model: string;
  readonly local: boolean;
}

export interface RecordPorts {
  connection(): CallConnection;
  /** The names of the tools a call with these options offers. */
  offered(options: Record<string, unknown>): readonly string[];
  /** Never rejects. */
  keep(vaultId: string, manifest: TurnManifest): Promise<void>;
}

export interface RecordedCall {
  readonly vaultId: string | null;
  readonly thread: string;
  readonly contextWindow: number;
  readonly assembly: AssemblyManifest;
  readonly options: Record<string, unknown>;
}

/** Runs one model call and keeps its manifest, answered, failed or stopped. */
export async function recorded(ports: RecordPorts, call: RecordedCall, run: () => Promise<LlmChatResult>): Promise<LlmChatResult> {
  const turnAt = new Date();
  const connection = ports.connection();
  const offered = ports.offered(call.options);
  let result: LlmChatResult | undefined;
  try {
    result = await run();
    return result;
  } finally {
    await ports.keep(
      call.vaultId ?? NO_VAULT,
      manifestFor({
        at: new Date(),
        turnAt,
        conversation: call.thread,
        ...connection,
        contextWindow: call.contextWindow,
        assembly: call.assembly,
        tools: { offered, called: calledToolsOf(result?.toolTrace) },
        usage: manifestUsageOf(result?.usage),
      }),
    );
  }
}
