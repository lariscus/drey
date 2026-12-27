# Voice

Voice reads an answer aloud, sentence by sentence while it is still being written, in German or English, with a speech program on the owner's own computer. It is a block of its own because it can be switched off, and because only it needs that program.

This page opens the block *Voice* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the button in the composer that switches reading on and off and stops it, and the same as a command,
- turning the Markdown of an answer into sentences that can be said,
- running the speech program (Pocket TTS) and playing its sound,
- installing the speech program and the voices of a language when the owner presses *Install*, and removing them,
- the page in the settings: languages, voices, speed, a sample sentence, own files.

**It is not responsible for**

- the answer: the [conversation core](../../conversation-core/README.md) says what stands on screen, whichever plugin owns the conversation,
- own files: a program and a model folder the owner brings are read, never changed,
- speech to text: the [dictation](../../../capabilities/spelling-and-dictation.md) of the window.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| A button in the tool row of every composer | Conversation core | Read aloud, stop, or go to what is missing |
| The command `voice.readAnswers` | Shell | The same with a key |
| A settings page | Shell | Install and remove a language, voices, speed, sample, own files |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin SDK](../../plugin-host/README.md) | The answer on screen (`ConversationScreen.answer`), settings, dialogs, calls from window to main process |
| Pocket TTS, a program Drey installed or the owner brought | Turn a sentence into sound |
| GitHub and Hugging Face | The files of the list, on a press ([ADR-0178](../../../../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md)) |

## Building block view

![In the window the button hears the answer, Voice cuts it into sentences, Speaker asks for them one by one and SoundQueue plays them; in the main process Languages installs what is listed, and VoiceService runs the speech program with those files or the owner's own](parts.svg)

*The window decides what is said and plays it; the main process alone loads files and starts the program.*

### `voiceButton` and the settings page

The button is a strip of the composer. It hands on each change of the answer on screen and shows one of four states: off, on, reading, or grey while something is missing; then its tip names the reason, or how far the voice is loaded, and a press opens the settings. Reading lasts from the first words of an answer to its last sound, so the button does not change between two sentences.

### `Voice`: what is read

It knows the switch, the answer of each conversation on screen and how far the last new one is read. Whatever ends an answer ends the voice: a new message, *Stop*, a new answer, another chat, a closed conversation. The rest of a stopped answer is not taken up again. An answer that stood there before the switch was put on is not read.

It also decides the language: by the small words of the text when the first sentence is ready, and for the whole answer. Where the words do not tell, the language of the answer before counts, at the first one a language that can be read.

### `spokenPieces`: Markdown as sentences

A pure function from the text so far to the sentences that are finished, each with the silence after it. A sentence it gave once stays the same however the answer goes on, so `Voice` only keeps a count. Code is announced once and not read, a table is reduced to its columns and the number of its rows, an address becomes the name of its site. The few words it puts in follow the language of the answer, not that of the interface.

In a German answer `forGermanVoice` writes English words the way a German voice has to read them, such as *Mörtsch* for *Merge*: a plain list of whole words and verb stems (`english-words.ts`), and only words the voice says wrong without it.

### `Speaker` and `SoundQueue`

`Speaker` asks for one sentence at a time and prepares the next while the last is still heard, up to eight seconds ahead. `SoundQueue` schedules each stretch of sound where the last one ends. Emptying it silences what plays and what is scheduled, and gives the sound device back.

### `VoiceService`

It says one sentence at a time; a new one ends the one before. For each language it finds what reads it: the owner's files where he said so, else the installed ones, else what reads the other language. It names what is missing. Each failure has a sentence in the catalog.

### `Languages`: installing and removing

It loads the files of the list (`VOICE_LIST`), one language at a time for all windows, and puts them in place when all are checked. What an installation left behind is read from the disk, so one that ended with Drey goes on like one that was stopped by hand. It starts the program once at the end, to see that the computer lets it run. An installed program that is gone or another file is named as that, and *Try again* loads it anew. `OneDrey` keeps a second Drey on the same computer out of the folder meanwhile.

### `FileLoader`

It loads one file into a part file and goes on from where the part ends. A lost connection is tried again a few times with growing pauses. It checks the host at each redirect, the size while it loads and the checksum at the end. A minute without a byte counts as no network. An answer that is not the part it asked for begins the file anew; one that is no file at all, such as a page with an explanation, ends the attempt and leaves the part as it is.

### `SpeechProgram`

Each sentence is one run of the program: the words go in through standard input, the sound comes out of standard output while it is made. A run that gives no sound for 30 seconds is ended.

### `TrimSilence` and `Faster`: the shape of the sound

The model puts about a second of silence around each sentence and speaks slowly, and the program has no option for either. `TrimSilence` cuts the silence before the first and behind the last word, so the pause that is heard is the one `spokenPieces` set. `Faster` lays the sound together from pieces that stand closer, which shortens it and leaves the height of the voice as it is. Both work on the stream, so the first sound does not wait for the end of the sentence.

### `OwnFilesReader`, `readModel` and `ChoiceStore`

`OwnFilesReader` says whether the owner's program and model folder can speak. `readModel` looks into the model folder, lists its voices (one named Anna speaks as long as the owner chose none) and makes a copy of the model's description in which every file is the one in that folder. `ChoiceStore` keeps what the owner chose, in a file of the main process. One without the entry that says what the own files read means that they read every answer.

## Runtime view

### From a finished sentence to its sound

```mermaid
sequenceDiagram
    participant A as Answer on screen
    participant V as Voice (window)
    participant S as Speaker (window)
    participant M as VoiceService (main)
    participant P as Speech program
    A->>V: the text so far
    V->>S: sentences that are new
    S->>M: say sentence 1
    M->>P: start, words to standard input
    P-->>M: sound, while it is made
    M-->>S: stretches of sound
    S->>S: play without a gap
    S->>M: say sentence 2, ahead of time
    A->>V: a new message was sent
    V->>S: stop
    S->>S: silent at once
    S->>M: stop
    M->>P: end the run
```

The window is silent before the main process hears of the stop. Sound that is still on its way carries the number of its sentence and is dropped. If the program fails, the window says so once, the rest of that answer stays unread, and the chat goes on.

### Installing a language

```mermaid
stateDiagram-v2
    [*] --> None
    None --> Loading: Install
    Loading --> Stopped: Cancel, no network, Drey ends
    Loading --> Stopped: a wrong file, deleted
    Loading --> Stopped: the host does not give the file
    Stopped --> Loading: Continue, Try again
    Stopped --> None: Discard
    Loading --> Installed: every file checked, the program starts
    Loading --> Refused: the program does not start
    Installed --> Refused: the program is gone or another
    Refused --> Loading: Try again
    Installed --> None: Remove
    Refused --> None: Remove
```

Nothing goes on by itself: only a press leaves *Stopped*. A refused program reads nothing.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Whether answers are read | The plugin's settings, per computer | Off |
| The languages: `program/`, `german/`, `english/`, and `loading/` for what is not complete | `Drey\voice` in the local application data on Windows, `drey/voice` in the data folder on Linux | The owner installs again. Uninstalling Drey deletes it |
| Own files and what they read, the voice of each language, speed | `voice/choice.json` in Drey's data folder, written only by the main process | The owner chooses again |
| The descriptions of the models with local places | `.yaml` files beside it | Written again when it is needed |
| Sentences and sound | Memory, until they are heard | Never written to disk |

### Rules

| Rule | Why | Held by |
|---|---|---|
| The program gets no way to the network: no address in the model's description, proxies that lead nowhere, no keys in its environment. | It downloads what it does not find, and an answer may come from a private conversation. | `voice-service.process.spec.ts` |
| The words go through standard input, never onto the command line or into a file. | Other programs can read a command line. | `voice-service.process.spec.ts` |
| The window never names the program to start, nor an address or a file to load. | A mistake in the window could otherwise start anything. | *nothing* |
| Only listed files from listed hosts are loaded, over `https`, and a file with another checksum is deleted. | A server, a redirect or a proxy could otherwise choose what runs here. | `file-loader.spec.ts` |
| No installed program starts before every file is checked, and its checksum is checked again in each run of Drey. | Half an installation, or a program somebody exchanged, would run. | `languages.spec.ts` |
| Stopping silences the window first and then ends the program. | The voice must not talk on while a process is being ended. | `voice.spec.ts`, `sound-queue.spec.ts` |
| Name no conversation and no plugin that owns one. | Every conversation is read the same way. | *nothing* |

## Architecture decisions

**One run of the program for each sentence, instead of its server.** The program can also serve on a local port. That port has no key, so a web page could make it speak and fetch any address, and the loaded model would stay in memory. A run of its own has no port and leaves nothing behind. The price is that the model is loaded again for each sentence, which delays the first sound; the following sentences are prepared ahead. `⚠ proposed`

**The network is taken from the program by its environment.** The proxies it obeys lead to an address that does not exist. The price is that this holds for a program that obeys them, as Pocket TTS does; it is no wall around a program that wants out. `⚠ proposed`

**The program and the voices come from a list that ships with Drey, on a press.** The reasons and the price are in [ADR-0178](../../../../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md). `⚠ proposed`

**The plugin starts switched off.** It runs a program that is not Drey's.

## Risks and technical debt

- The options and the output of Pocket TTS are its own and can change with a version. A program without the expected options is refused; a change in the sound itself is not noticed.
- If a host moves a file, *Install* fails until the next version of Drey. The page says that the host does not give the file.
- A newer list is not offered as an update of what is installed. There is only one list so far.
- *Install* works on Windows with an ordinary processor alone. Elsewhere it is grey, and own files work.
- Voices of other programs cannot be used.
- An English answer read by a German voice, because English is not installed, sounds German: the list helps single words, not whole sentences.
- A larger model can be slower than it is heard on a busy computer. Then gaps come between the sentences.
