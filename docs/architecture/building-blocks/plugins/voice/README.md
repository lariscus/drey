# Voice

Voice reads an answer aloud, sentence by sentence while it is still being written, and writes down what the owner says into the message field. With both it holds a conversation: a pause sends, the answer is read, the microphone goes on again. All of it works in German and English, with programs on the owner's own computer. It is a block of its own because it can be switched off, and because only it needs these programs.

This page opens the block *Voice* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the button in the composer that switches reading on and off and stops it, and the same as a command,
- turning the Markdown of an answer into sentences that can be said,
- running the speech program (Pocket TTS), or on a strong graphics card the voice for both languages (`drey-voice`), and playing its sound,
- opening the microphone while the owner dictates, and running the speech recognition (sherpa-onnx with the model Nemotron),
- the conversation by voice: when the microphone goes on, when a pause sends, when it is over,
- installing the speech program with the voices of a language, and the speech recognition, when the owner presses *Install*, and removing them,
- the page in the settings: languages, voices, speed, a sample sentence, the recognition, the language it expects and the pause that sends, own files.

**It is not responsible for**

- the answer: the [conversation core](../../conversation-core/README.md) says what stands on screen, whichever plugin owns the conversation,
- own files: a program and a model folder the owner brings, with the voices in it, are read, never changed or copied,
- the message field: the conversation core draws the state of a dictation or a conversation, writes the words and sends them; cards and dialogs are not seen here, only that one waits, or that a menu of the field is open; without an installed recognition its microphone starts the [dictation of Windows](../../../capabilities/spelling-and-dictation.md#dictation).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| A button in the tool row of every composer | Conversation core | Read aloud, stop, or go to what is missing |
| The command `voice.readAnswers` | Shell | The same with a key |
| A second button there, and the command `voice.talk` | Conversation core, Shell | Begin and end a conversation by voice |
| A `DictationSource` | Conversation core | Whether it can listen, and one dictation: state, loudness, words, end |
| A settings page | Shell | Install and remove a language or the recognition, voices, speed, sample, own files |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin SDK](../../plugin-host/README.md) | The answer on screen (`ConversationScreen.answer`), the conversation in the field (`ConversationScreen.talk`), settings, dialogs, calls from window to main process |
| Pocket TTS, a program Drey installed or the owner brought | Turn a sentence into sound |
| `drey-voice`, a program of Drey's own over qwentts.cpp | Turn a sentence of German, English or both into sound, over pipes ([ADR-0187](../../../../09_architecture_decisions/0187-one-voice-for-both-languages-runs-in-a-program-of-dreys-own.md)) |
| sherpa-onnx, a library Drey installed | Turn sound into words, in a process of its own ([ADR-0182](../../../../09_architecture_decisions/0182-drey-listens-with-a-recognition-program-of-its-own.md)) |
| GitHub, Hugging Face and the npm registry | The files of the lists, on a press ([ADR-0178](../../../../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md)) |

## Building block view

![In the window the button hears the answer, Voice cuts it into sentences, Speaker asks for them one by one and SoundQueue plays them; in the main process Languages installs what is listed, and VoiceService runs the speech program with those files or the owner's own, or lets BothReader speak; Listening opens the microphone and Recognizer runs the recognition in its own process](parts.svg)

*The window has the sound, spoken and heard; the main process alone loads files and starts the programs.*

### `voiceButton` and the settings page

The button is a strip of the composer. It hands on each change of the answer on screen and shows one of four states: off, on, reading, or grey while something is missing; then its tip names the reason, or how far the voice is loaded, and a press opens the settings. Reading lasts from the first words of an answer to its last sound, so the button does not change between two sentences.

### `Voice`: what is read

It knows the switch, the answer of each conversation on screen and how far the last new one is read. Whatever ends an answer ends the voice: a new message, *Stop*, a new answer, another chat, a closed conversation. The rest of a stopped answer is not taken up again. An answer that stood there before the switch was put on is not read.

It also decides the language: by the small words of the text when the first sentence is ready, and for the whole answer. Where the words do not tell, the language of the answer before counts, at the first one a language that can be read.

### `spokenPieces`: Markdown as sentences

A pure function from the text so far to the sentences that are finished, each with the silence after it. A sentence it gave once stays the same however the answer goes on, so `Voice` only keeps a count. Code is announced once and not read, a table is reduced to its columns and the number of its rows, an address becomes the name of its site. The few words it puts in follow the language of the answer, not that of the interface.

### `Speaker` and `SoundQueue`

`Speaker` asks for one sentence at a time and prepares the next while the last is still heard, up to eight seconds ahead. `SoundQueue` schedules each stretch of sound where the last one ends. Emptying it silences what plays and what is scheduled, and gives the sound device back.

### `Awaited`

It tells the main process that an answer is coming that will be read, when the chat begins to work, when reading is switched on or a conversation begins, and again with the first words, so that a model that takes seconds to load is there in time.

### `VoiceService`

It says one sentence at a time; a new one ends the one before. The window never learns which program speaks: a sentence goes in, its sound comes out, and `VoiceService` alone passes a sentence on from the voice for both languages to Pocket TTS. For each language it finds what reads it: the owner's files where he said so, else the installed ones, else what reads the other language. It names what is missing. Each failure has a sentence in the catalog.

Before a German sentence goes to Pocket TTS, `forGermanVoice` writes its English words the way a German voice has to read them, such as *Mörtsch* for *Merge*: a plain list of whole words and verb stems (`english-words.ts`), and only words the voice says wrong without it. The voice for both languages gets the sentence as it was written.

### `BothReader`: one voice for both languages

It says a sentence, or answers that others have to. One voice reads an answer: where the model is not loaded five seconds after the first finished sentence, Pocket TTS reads all of that answer. When the program ends in a sentence, Pocket TTS says the same sentence again and goes on; the window is told once, and the voice is tried again after a restart of Drey or by *Try it*. A sentence the program does not say is asked for once more, unless some of it was heard; when that fails too, Pocket TTS reads the rest of this answer, and the next one is tried again. Three such answers in a row count as a failure. When three sentences in a row take longer than they sound (`Pace`; the first one of an answer does not count, as the card wakes up with it), the answer is read to its end, Pocket TTS reads the next ones, and after five minutes the voice is tried again. When the computer goes to sleep, the sentence and the program end, and that is no failure. An answer this voice began is not passed on because the memory of the card got short in the middle. Where nothing else can read, it waits as long as it takes and reads on when it is slow; a sentence it cannot say ends this answer, and a failure ends the reading.

`readingOf` tells for each sentence whether it is German, English or both, by small words that belong to one language and a list of English words that stand in German sentences. The voices are Anna and every `.spk` file in the owner's model folder that holds 2,048 finite numbers. A file is read for each sentence and kept nowhere.

Its installation follows `Installation` below, with an archive for the program and two files for the model. A program that is gone or was exchanged comes back without the model being loaded again. The last step is the measurement of the graphics card: an installation that ends before it is not through, and *Continue* measures. Too slow a card is no failed installation: the files are there, and the page says why nothing is read. After it the voice reads both languages, but a voice of the owner's own for both that he chose before stays.

### `BothLoader` and `BothVoice`: its program and its card

`BothLoader` checks the program, picks the graphics card with the most memory of its own and measures it once with a sentence, said twice: the first time on a computer the card gets its programs, which takes half a minute, so only the second time counts. The name of the card and the result are kept; another card is measured anew. While another program holds the memory, the model is not loaded. `checkCards` reads from the registry whether a card fits, before anything is downloaded; a chip of AMD that calls memory of the computer its own is known by its name. `BothVoice` keeps the program with its model for five minutes after the last sentence and ends it when a sentence goes wrong. The program ends itself when its input closes.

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

### `Listening` and `openMicrophone`: one dictation

`Listening` knows one run at a time, from the press to the last word. It opens the microphone only when the recognition says it is ready, and closes it at every end: the press, a minute without a word, a hidden window, a locked computer, a lost microphone, a recognition that ends, or the plugin that goes. Closing stops the track, so Windows no longer shows the microphone in use. The words that are still on their way after that come. Loud sound for three seconds without a word is told as *unheard*. While somebody dictates, no answer is read aloud: the microphone would hear it.

`openMicrophone` lets a small program on the window's thread for sound (`page/hear.ts`) gather a tenth of a second at a time.

### `Conversation`: when it listens and when it sends

It knows one conversation in the window and what it is doing: listening, sending, waiting for the chat and the voice, waiting for the owner's hand, being corrected, or resting after long work. The [conversation core](../../conversation-core/README.md) owns the field; `Conversation` asks it to listen, to send and to show (`ScreenTalk`), and hears whether the chat rests, works or waits for him. The main process tells it when another window begins to listen: then it is over here.

- After one second of silence it closes the ring around *Send*, after the chosen pause it sends. The message goes out with its last word.
- When the chat rests and the voice is silent, the microphone goes on again. Not after more than two minutes of work: he may have left the room.
- While a card or a dialog waits, the microphone is off, and the voice says so once. Of several within ten seconds only the first is said.
- A run that ends by itself ends the conversation, and so does a voice that fails.

It knows of the voice only what `Voice` offers: that it reads, and one sentence to say. During a conversation answers are read whatever the switch says, and the switch stays as it was.

`Pause` counts the silence in the sound itself. Words come up to a second after they were spoken, on a busy computer later still; the pause would become longer by that. So it counts from the last tenth of a second that was loud. A voice too quiet for that is known by its words and counted as far as the recognition has come, so that a slow computer does not cut it off. A fan or a keyboard is known by the words that do not come.

### `ListeningService` and `Recognizer`

`ListeningService` connects the run of a window with the recognizer. `Recognizer` starts the process with the first run, keeps it for five minutes after the last sound and then ends it. A run that begins ends the one before, whose last words still reach their window. A finished run that gives no sign for ten seconds is stuck: the process ends and the window is told. After the plugin is switched off, no run starts the process any more. In the process `RecognizerCore` hands the sound to sherpa-onnx, whose words only ever grow. When a run is finished, a second of silence goes behind the sound, because the model hears in stretches of 0.56 seconds and would keep the last word.

### `Installation`: the recognition and the voice for both languages

It follows the same steps as `Languages`, for a set that belongs together: load, check, unpack, start once. `Recognition` is the set of two archives; `BothReader` has another. `SetFiles` knows what of a set lies on the disk, also what a crash left while it was put in place. What a crash left of a removed set is deleted when Drey starts. A repair that did not end leaves what is wrong with the program as it was. `unpack` runs in a thread of its own and takes about a minute. It writes only the listed files, under Drey's names, and ends when one is another file than the listed one. One thing is loaded at a time: a language, the voice for both or the recognition.

Windows lets a folder be renamed while another Drey runs a program from it, and only refuses to delete it. So before the files of the recognition or the last language are removed or replaced, `assertFree` asks whether each one can be written. If not, nothing moves and the owner is told that another Drey uses them.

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

### Dictating

```mermaid
sequenceDiagram
    participant C as Message field
    participant L as Listening (window)
    participant M as ListeningService (main)
    participant R as Recognizer process
    C->>L: start, the window may open the microphone
    L->>M: listen
    M->>R: start and load the model, if it is not there
    R-->>L: ready
    L->>L: open the microphone
    loop every tenth of a second
        L->>R: sound
        R-->>C: every word so far
    end
    C->>L: finish
    L->>L: give the microphone back
    L->>R: no more sound
    R-->>C: the last words
```

If the process ends in the middle, the words so far stay in the field and a notice says so. The next press starts a new one.

### A conversation

```mermaid
stateDiagram-v2
    [*] --> Listening: a press on the button
    Listening --> Sending: a pause, or Enter
    Sending --> Working: the last word stands there, the message goes
    Listening --> Correcting: he types or clicks into the text
    Correcting --> Working: he sends
    Working --> Listening: answered and read
    Working --> Listening: he presses the microphone
    Working --> Resting: it took more than two minutes
    Resting --> Listening: he presses the microphone
    Listening --> Waiting: a card or a dialog
    Working --> Waiting: a card or a dialog
    Waiting --> Working: he decided
    Listening --> [*]: a press, Esc, a minute without a word
```

`Esc`, another chat, the end of the chat, a hidden window or a locked computer end it from everywhere.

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

Nothing goes on by itself: only a press leaves *Stopped*. A refused program reads nothing. The recognition is installed the same way, with the step of unpacking before the first start.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Whether answers are read | The plugin's settings, per computer | Off |
| The languages: `program/`, `german/`, `english/`, and `loading/` for what is not complete | `Drey\voice` in the local application data on Windows, `drey/voice` in the data folder on Linux | The owner installs again. Uninstalling Drey deletes it |
| The recognition: `listening/` | The same folder | The same |
| The voice for both languages: `both/` | The same folder | The same |
| The numbers of the owner's own voice | The `.spk` file in his model folder, read by the main process | His own: Drey keeps no copy |
| Own files and what they read, the voice of each language, the measured graphics card, speed, the language of the recognition, the pause that sends | `voice/choice.json` in Drey's data folder, written only by the main process | The owner chooses again |
| The descriptions of the models with local places | `.yaml` files beside it | Written again when it is needed |
| Sentences to read, and sound, spoken or heard | Memory, until they are heard or recognized | Never written to disk or into a log |
| Recognized words | The message field. Not sent yet, they are a draft like typed ones, which the conversation core keeps in the window's `localStorage` | Never written into a log |

### Rules

| Rule | Why | Held by |
|---|---|---|
| The program gets no way to the network: no address in the model's description, proxies that lead nowhere, no keys in its environment. | It downloads what it does not find, and an answer may come from a private conversation. | `voice-service.process.spec.ts` |
| The words go through standard input, never onto the command line or into a file. | Other programs can read a command line. | `voice-service.process.spec.ts` |
| The voice for both languages has no port, a small environment and no log, and does not outlive Drey. | Whoever could reach it could speak in the owner's voice. | `both-voice.process.spec.ts`; the port: *nothing* |
| The window never names the program to start, nor an address or a file to load. | A mistake in the window could otherwise start anything. | *nothing* |
| Only listed files from listed hosts are loaded, over `https`, and a file with another checksum is deleted. | A server, a redirect or a proxy could otherwise choose what runs here. | `shared/node/file-loader.spec.ts` |
| The voice for both languages is offered only with a complete list: fixed addresses, sizes and checksums. | A list with a gap would load a file nobody looked at. | `both-installation.process.spec.ts` |
| No installed program starts before every file is checked, and its checksum is checked again in each run of Drey. | Half an installation, or a program somebody exchanged, would run. | `languages.spec.ts`, `both-installation.process.spec.ts` |
| The microphone is closed at every end of a dictation, and never opened before the recognition is ready. | An open microphone nobody knows of is the worst this plugin could do. | `listening.spec.ts` |
| While a card or a dialog waits, a conversation keeps the microphone off, and what was about to go out does not. | Nothing that approves or changes something is answered by voice. | `conversation-in-field.spec.ts`, `composer-talk.spec.ts` |
| Nothing of the recognition is loaded outside its process, or before its files are checked. | A crash of the library would take Drey along; an exchanged file would run. | `recognition.spec.ts`; the process: *nothing* |
| Stopping silences the window first and then ends the program. | The voice must not talk on while a process is being ended. | `voice.spec.ts`, `sound-queue.spec.ts` |
| Name no conversation and no plugin that owns one. | Every conversation is read the same way. | *nothing* |

## Architecture decisions

**One run of the program for each sentence, instead of its server.** The program can also serve on a local port. That port has no key, so a web page could make it speak and fetch any address, and the loaded model would stay in memory. A run of its own has no port and leaves nothing behind. The price is that the model is loaded again for each sentence, which delays the first sound; the following sentences are prepared ahead. `⚠ proposed`

**The network is taken from the program by its environment.** The proxies it obeys lead to an address that does not exist. The price is that this holds for a program that obeys them, as Pocket TTS does; it is no wall around a program that wants out. `⚠ proposed`

**The program and the voices come from a list that ships with Drey, on a press.** The reasons and the price are in [ADR-0178](../../../../09_architecture_decisions/0178-drey-fetches-the-voice-from-a-fixed-list.md). `⚠ proposed`

**The voice for both languages runs in a program of Drey's own, over pipes.** The reasons and the price are in [ADR-0187](../../../../09_architecture_decisions/0187-one-voice-for-both-languages-runs-in-a-program-of-dreys-own.md). `⚠ proposed`

**The recognition runs in a process of its own, and the window gets the microphone only during a dictation.** The reasons and the price are in [ADR-0182](../../../../09_architecture_decisions/0182-drey-listens-with-a-recognition-program-of-its-own.md). `⚠ proposed`

**The plugin holds the conversation, the conversation core the field.** The reasons and the price are in [ADR-0185](../../../../09_architecture_decisions/0185-a-pause-sends-in-a-conversation-by-voice.md). `⚠ proposed`

**Drey unpacks bzip2 with code of its own.** Node cannot, and the program of Windows that can is not on every computer for certain. The price is a decoder of about 250 lines in the plugin. The checksum of each unpacked file says whether it did its work. `⚠ proposed`

**The plugin starts switched off.** It runs programs that are not Drey's.

## Risks and technical debt

- The options and the output of Pocket TTS are its own and can change with a version. A program without the expected options is refused; a change in the sound itself is not noticed.
- If a host moves a file, *Install* fails until the next version of Drey. The page says that the host does not give the file.
- A newer list is not offered as an update of what is installed. There is only one list so far.
- *Install* works on Windows with an ordinary processor alone. Elsewhere it is grey, and own files work.
- Voices of other programs cannot be used.
- `drey-voice` is not released yet, and `BOTH_LIST` names no address for it. Until it does, the voice for both languages is neither offered nor started.
- A new version of a set is loaded whole, 2.4 GB for the voice for both languages also when only its program is new, and the folder of the version before stays until *Remove*.
- An English answer read by a German voice, because English is not installed, sounds German: the list helps single words, not whole sentences.
- The recognition takes 0.8 to 1.1 GB of memory while it is loaded. On a computer that cannot keep up, the words come later; none is lost.
- It writes down wrong words where German and English mix, and mostly leaves out the last mark of a sentence. In a conversation they go out with the pause.
- A larger model can be slower than it is heard on a busy computer. Then gaps come between the sentences.
