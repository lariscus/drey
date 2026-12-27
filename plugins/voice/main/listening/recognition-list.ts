/**
 * What Drey fetches to write down what is said: the only source of what is loaded and started. Program: sherpa-onnx by
 * k2-fsa. Model: Nemotron 3.5 by NVIDIA, in the form k2-fsa published for that program.
 */
import type { ListedFile } from '../voice-list';

export interface ListedEntry {
  /** Its path in the archive, only compared, and its name in Drey's folder. */
  readonly entry: string;
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ListedArchive extends ListedFile {
  readonly packed: 'gzip' | 'bzip2';
  /** The files that are taken out of it. */
  readonly entries: readonly ListedEntry[];
}

export interface RecognitionList {
  /** Raised with every change of its files. */
  readonly version: string;
  readonly hosts: readonly string[];
  readonly program: ListedArchive;
  readonly model: ListedArchive;
}

const MODEL = 'sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11';

export const RECOGNITION_LIST: RecognitionList = {
  version: '1',
  hosts: ['registry.npmjs.org', 'github.com', 'release-assets.githubusercontent.com'],
  program: {
    name: 'sherpa-onnx-win-x64-2.0.4.tgz',
    kind: 'program',
    url: 'https://registry.npmjs.org/sherpa-onnx-win-x64/-/sherpa-onnx-win-x64-2.0.4.tgz',
    bytes: 9_321_134,
    sha256: 'c06fd841b2b3c62b2c4f31b47a5262c4924d30872c2f4b6ba415f8cc40e44cee',
    packed: 'gzip',
    entries: [
      { entry: 'package/sherpa-onnx.node', name: 'sherpa-onnx.node', bytes: 760_320, sha256: '8501a425761496a0938d9cb53ee4f012dc69b1dfc4ea26c8fabac1dbf5d785fd' },
      { entry: 'package/sherpa-onnx-c-api.dll', name: 'sherpa-onnx-c-api.dll', bytes: 5_864_960, sha256: 'a04ecaa783110bb823e712e0b15f9c38382d793e40410ba9350929b6716c07ec' },
      { entry: 'package/onnxruntime.dll', name: 'onnxruntime.dll', bytes: 17_799_168, sha256: '7f66f939a881baf4f46a2216496798edf4a1429878b646d12674aa62f27d8a25' },
      { entry: 'package/onnxruntime_providers_shared.dll', name: 'onnxruntime_providers_shared.dll', bytes: 104_960, sha256: '551d0e1fe4c227d8542314ba718d52f4379e0c7bfe729a37c59833a884e27b4d' },
    ],
  },
  model: {
    name: `${MODEL}.tar.bz2`,
    kind: 'model',
    url: `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${MODEL}.tar.bz2`,
    bytes: 475_271_763,
    sha256: 'c6bf5e0df765f9d5b43bc9e0536d4b4b3e7d40bdf5ecf13e45f134c51c05ae3a',
    packed: 'bzip2',
    entries: [
      { entry: `${MODEL}/encoder.int8.onnx`, name: 'encoder.onnx', bytes: 657_601_403, sha256: '012e9321373af99021415e0b0eb3ec827b4be3153be6f30d9b448fe65e896e68' },
      { entry: `${MODEL}/decoder.int8.onnx`, name: 'decoder.onnx', bytes: 14_978_075, sha256: '19f9c98fc6d0a2c33a65a43b36fdb2e914c26c0aa9764be3aebc502a1e982fb0' },
      { entry: `${MODEL}/joiner.int8.onnx`, name: 'joiner.onnx', bytes: 9_504_438, sha256: '4101c7c679a0bc30483794b27a059e34e79232aa2068d78d51231a22c8b0d7ce' },
      { entry: `${MODEL}/tokens.txt`, name: 'tokens.txt', bytes: 131_440, sha256: '729cc103155bafa785f9cd45746cd41cabe97eab7182fc04d594129587958f8a' },
    ],
  },
};
