/** What a program's answer was made of so far: its replies, the calls of each and what they answered (ADR-0211). */
import { addUsage, answerText, type ChatMessage, type LlmChatResult, type LlmUsage, type ToolAnswer } from '../../shared/llm';

/**
 * What stands for a call that ended without an answer: the program gave it up, or the answer was over. Prompt text. A call
 * to a foreign server can have been done all the same.
 */
export const GIVEN_UP = 'Error: this call was given up before it was answered. If it was to change something, look whether that happened before you call it again.';

interface Call {
  readonly id: string;
  readonly name: string;
  readonly argsJson: string;
  answer?: string;
}

/** One reply of the model: its words, then the calls it makes. */
interface Reply {
  text: string;
  reasoning: string;
  readonly calls: Call[];
}

const newReply = (): Reply => ({ text: '', reasoning: '', calls: [] });

export class AnswerRecord {
  private readonly replies: Reply[] = [newReply()];
  private readonly usage: LlmUsage = {};
  private calls = 0;
  /** Rounds that a `step` began. */
  private rounds = 0;
  /** Rounds Drey takes for such since the last `step`: a call after an answered one. */
  private guessed = 0;
  /** The plugin said that a reply begins, and no call came since. */
  private stepped = true;
  /** The next call belongs to a new round. */
  private roundOver = true;
  /** A call came since the reply began. */
  private called = false;
  /** How often the model surely began a reply: the plugin said so, or words came after a call. */
  begun = 0;
  /** The user's round budget ran out. */
  budgetUsedUp = false;

  text(piece: string): void {
    this.speaking().text += piece;
  }

  reasoning(piece: string): void {
    this.speaking().reasoning += piece;
  }

  used(usage: LlmUsage): void {
    addUsage(this.usage, usage);
  }

  /** The plugin says that the model begins a new reply. So the calls since the last one were a single reply. */
  step(): void {
    this.stepped = true;
    this.guessed = 0;
    this.begin();
  }

  private begin(): void {
    this.begun++;
    this.called = false;
    this.roundOver = true;
    this.newReply();
  }

  /**
   * A call came in; answers its round, counted from 1. Calls that come before one of them is over are one round. After
   * that Drey takes the next for the model's next reply, until a `step` says that they were one: a plugin that never says
   * it does not get past the user's budget.
   */
  came(): number {
    this.called = true;
    if (this.roundOver) {
      if (this.stepped) {
        this.rounds++;
      } else {
        this.guessed++;
      }
      this.stepped = false;
      this.roundOver = false;
      if (this.last.calls.length > 0) {
        this.newReply();
      }
    }
    return this.rounds + this.guessed;
  }

  /** A call was answered or given up. */
  callOver(): void {
    this.roundOver = true;
  }

  call(name: string, argsJson: string): { readonly id: string; answered(answer: ToolAnswer): void } {
    const call: Call = { id: `call-${++this.calls}`, name, argsJson };
    this.last.calls.push(call);
    return { id: call.id, answered: (answer) => void (call.answer = answerText(answer)) };
  }

  /** `final`: the text of the answer; absent: what the last reply says. */
  result(final?: string): LlmChatResult {
    const reasoning = this.replies.flatMap((reply) => (reply.reasoning === '' ? [] : [reply.reasoning])).join('\n\n');
    const toolTrace = this.replies.flatMap(traceOf);
    return {
      text: final ?? (this.last.calls.length === 0 ? this.last.text : ''),
      ...(reasoning === '' ? {} : { reasoning }),
      ...(Object.keys(this.usage).length === 0 ? {} : { usage: this.usage }),
      ...(toolTrace.length === 0 ? {} : { toolTrace }),
      ...(this.budgetUsedUp ? { toolBudgetExhausted: true } : {}),
    };
  }

  private get last(): Reply {
    return this.replies.at(-1)!;
  }

  private newReply(): void {
    const { text, reasoning, calls } = this.last;
    if (text !== '' || reasoning !== '' || calls.length > 0) {
      this.replies.push(newReply());
    }
  }

  /** Words after a call are a new reply, also where the plugin did not say so or the call has no answer yet. */
  private speaking(): Reply {
    if (this.called) {
      this.begin();
    }
    return this.last;
  }
}

/** As the tool loop keeps it: the reply with its calls, then what each answered. */
function traceOf({ text, calls }: Reply): ChatMessage[] {
  if (calls.length === 0) {
    return [];
  }
  return [
    { role: 'assistant', content: text === '' ? null : text, tool_calls: calls.map(({ id, name, argsJson }) => ({ id, type: 'function', function: { name, arguments: argsJson } })) },
    ...calls.map(({ id, answer }): ChatMessage => ({ role: 'tool', tool_call_id: id, content: answer ?? GIVEN_UP })),
  ];
}
