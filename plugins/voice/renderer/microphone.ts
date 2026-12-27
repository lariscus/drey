/** The microphone of this computer, open from `openMicrophone` until `close`. Its sound goes to `heard` and nowhere else. */
import { HEARD_RATE } from '../shared/listening.js';

/** The built `page/hear.ts`. */
const HEAR = 'plugin://voice/page/hear.js';

export interface OpenMicrophone {
  /** Gives the microphone back to the system: Windows no longer shows it in use. */
  close(): void;
}

export interface MicrophoneListener {
  /** A tenth of a second. */
  heard(samples: Float32Array): void;
  /** It was pulled out, or the system took it away. */
  lost(): void;
}

export async function openMicrophone(on: MicrophoneListener): Promise<OpenMicrophone> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let context: AudioContext | null = null;
  let closed = false;
  const close = (): void => {
    closed = true;
    stream.getTracks().forEach((track) => track.stop());
    void context?.close().catch(() => undefined);
    context = null;
  };
  // Not told of a track that `close` stops.
  stream.getTracks().forEach((track) => track.addEventListener('ended', on.lost));
  try {
    context = new AudioContext({ sampleRate: HEARD_RATE });
    await context.audioWorklet.addModule(HEAR);
    const end = new AudioWorkletNode(context, 'drey-hear', { numberOfOutputs: 0 });
    end.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (!closed) {
        on.heard(data);
      }
    };
    context.createMediaStreamSource(stream).connect(end);
    return { close };
  } catch (error) {
    close();
    throw error;
  }
}
