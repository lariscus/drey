/**
 * Reads one streamed answer into a dialect's sink. A stream that carries an error, or that ends before the answer did,
 * is an {@link LlmError} like every other failure; what was read until then has reached `onDelta` already.
 */
import { StreamFailure, reportedError, type StreamSink } from '../../../shared/llm';
import { LlmError } from '../llm-errors';

/** How much of a body without a single frame is kept, to see whether it is an error body. */
const STRAY_MAX = 10_000;

/** What was read so far; the debug log shows it also when the stream broke. */
export interface StreamProgress {
  text: string;
  chunks: number;
}

/** One `data:` frame of an SSE reply, or null for comments, event names and keep-alives. */
function sseData(line: string): string | null {
  const trimmed = line.trim();
  return trimmed.startsWith('data:') ? trimmed.slice(5).trim() : null;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The provider error of a broken stream. */
function asLlmError(failure: StreamFailure): LlmError {
  return failure.kind === 'reported'
    ? new LlmError('http', `The endpoint broke off its answer with an error${failure.detail === '' ? '.' : `: ${failure.detail}`}`)
    : new LlmError('bad-reply', 'The connection ended before the answer was complete. Send the message again.');
}

class SseReader {
  private buffer = '';
  private stray = '';
  private framed = false;
  /** The endpoint said it is done: nothing after it is read. */
  done = false;

  constructor(
    private readonly sink: StreamSink,
    private readonly progress: StreamProgress,
    private readonly onDelta: (delta: string) => void,
  ) {}

  feed(text: string): void {
    this.buffer += text;
    let newlineAt = this.buffer.indexOf('\n');
    while (newlineAt !== -1 && !this.done) {
      const line = this.buffer.slice(0, newlineAt);
      this.buffer = this.buffer.slice(newlineAt + 1);
      this.line(line);
      newlineAt = this.buffer.indexOf('\n');
    }
  }

  /** The stream is over: an answer that did not end is a failure, a body without any frame is left to the caller. */
  finish(): void {
    if (this.framed) {
      this.sink.assertEnded();
      return;
    }
    const error = reportedError(parsed(this.stray));
    if (error !== null) {
      throw new StreamFailure('reported', error);
    }
  }

  private line(line: string): void {
    const data = sseData(line);
    if (data === null) {
      if (!this.framed && this.stray.length < STRAY_MAX) {
        this.stray += `${line}\n`;
      }
      return;
    }
    this.framed = true;
    if (data === '[DONE]') {
      this.sink.end();
      this.done = true;
      return;
    }
    // A keep-alive or a frame that is no JSON is skipped.
    const payload = parsed(data);
    const delta = payload === undefined ? null : this.sink.push(payload);
    if (delta !== null && delta !== '') {
      this.progress.chunks++;
      this.progress.text += delta;
      this.show(delta);
    }
  }

  /** Whoever shows the text may be gone (a closed window); the answer is read to its end all the same. */
  private show(delta: string): void {
    try {
      this.onDelta(delta);
    } catch {
      // Not the answer's failure.
    }
  }
}

export async function readSse(body: ReadableStream<Uint8Array>, sink: StreamSink, onDelta: (delta: string) => void, progress: StreamProgress): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const sse = new SseReader(sink, progress, onDelta);
  try {
    while (!sse.done) {
      const { value, done } = await reader.read();
      // A last frame that arrives without its line break still counts.
      sse.feed(done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true }));
      if (done) {
        break;
      }
    }
    sse.finish();
  } catch (error) {
    throw error instanceof StreamFailure ? asLlmError(error) : error;
  } finally {
    // Nothing more is read: the endpoint need not go on. A body read to its end takes this as done.
    void reader.cancel().catch(() => undefined);
  }
}
