# drey-voice

The program behind the voice that speaks German and English in one: the model Qwen3-TTS over the C interface of
[qwentts.cpp](https://github.com/ServeurpersoCom/qwentts.cpp), for Drey alone. It speaks with whoever started it, over
standard input and output. It opens no port and no connection, writes no file, and ends when its input closes, so it
does not outlive Drey.

| File | What |
|---|---|
| `drey-voice.cpp` | The program: devices, model, the sentence that is said, its end |
| `requests.h` | Reads a line and trusts nothing in it |
| `requests-test.cpp` | The proof of that, run where it is built |
| `drey-voice.cmake` | Adds both to the build of qwentts.cpp |
| `anna.spk`, `LICENSE-anna.txt` | The voice that comes with the program, and whose work it is made from |

## Calls

- `drey-voice --list` writes one line of JSON: `version` and `devices`, each with `name`, `description`, `type`
  (`gpu`, `shared` for one without memory of its own, `cpu`, `other`), `total` and `free` in bytes.
- `drey-voice --model <talker.gguf> --codec <tokenizer.gguf> --device <description>` loads the model and speaks. The
  paths are absolute. The device is named by its description, because its number can be another one tomorrow.

Exit codes: 0 the input closed, 2 wrong arguments, 3 no such device, 4 the model could not be loaded, 5 anything else.

## In: one JSON object per line

| Line | Meaning |
|---|---|
| `{"voice": "<base64>"}` | The voice of all sentences after it: the 8,192 bytes of a `.spk` file, 2,048 finite 32 bit floats |
| `{"id", "text", "language", "temperature", "seed"}` | Say this. `language` is `german`, `english` or `auto`; `temperature` 0 to 2; `seed` a whole number from 0; `text` at most 4,000 bytes |
| `{"stop": id}` | Stop this sentence, said or waiting. One that has ended already is no error |

A line has at most 64 KB. Sentences are said one after the other.

## Out: frames

Three 32 bit little endian numbers, *kind*, *id*, *length*, then *length* bytes.

| Kind | Content |
|---|---|
| 1 ready | The description of the device; id 0. Comes once, when the model is loaded |
| 2 sound | 16 bit little endian samples, mono, 24,000 a second |
| 3 end | None. Everything of this sentence has been sent |
| 4 stopped | None. No more sound of this sentence comes |
| 5 failed | One word: `device` or `model` with id 0, and the program ends; `request`, `voice`, `busy`, `speech` or `endless` for one sentence |

Every sentence gets exactly one of 3, 4 and 5. `endless` comes behind its sound: the model may take 75 steps and 3 more
for each byte of the text, 2,048 at most, a step being 80 ms of sound, and found no end within them.

## Anna

`anna.spk` is made from 11.6 seconds that Pocket TTS spoke with Kyutai's voice `anna` (VCTK, speaker p228) and its large
German model: `qwen-codec --model <tokenizer> --talker <talker> -i <sound>` of the same qwentts.cpp. It also writes a
`.rvq`; that one gives the sound back and is deleted.

## How it is built

`.github/workflows/voice-program.yml` builds it on GitHub: by hand (*Run workflow*), or by a push to a branch whose
name begins with `qwentts-build`. It clones qwentts.cpp at a fixed commit, adds one line to its `CMakeLists.txt` that
takes in `drey-voice.cmake`, builds one file without a runtime of Microsoft's and without OpenMP, and checks it. The
file needs a processor with AVX2, FMA, F16C and BMI2, which is what ggml builds for when it is not told otherwise.
