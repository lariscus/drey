/** The program's sound without the silence around the words, and as fast as the user wants it. */
import { Faster } from './faster';
import { TrimSilence } from './sound-shape';

export function briskSound(speed: number, onSound: (samples: Buffer) => void): { take(samples: Buffer): void; end(): void } {
  const trim = new TrimSilence();
  const faster = new Faster(speed);
  const give = (samples: Int16Array): void => {
    if (samples.length > 0) {
      onSound(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    }
  };
  return {
    take: (samples) => give(faster.take(trim.take(new Int16Array(new Uint8Array(samples).buffer)))),
    end: () => {
      give(faster.take(trim.end()));
      give(faster.end());
    },
  };
}
