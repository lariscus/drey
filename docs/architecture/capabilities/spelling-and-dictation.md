# Spelling and dictation

You write a German note with an English paragraph in it. Both are checked, each in its own language, and the names of your project are not underlined once you have added them. Later you press the microphone and speak. Who checks, who listens, and where do your words go?

## The idea

**Drey checks spelling itself, on your computer.** The checker built into Chromium is switched off. It knows nothing of Markdown and would underline code, tags and links. Drey takes the words of your prose out of the Markdown, asks its own checker, and draws the underlines in the editor. No word leaves the computer.

**The language is chosen per paragraph.** A note that changes language in the middle is normal.

**When in doubt, nothing is underlined.** A wrong red line costs more trust than a missed mistake.

**You choose who listens when you dictate.** As Drey comes, the microphone starts the voice typing of Windows: Drey presses the two keys that you could press yourself, `Win+H`, and Windows types into the field that has the caret. With the speech recognition of the plugin [Voice](../building-blocks/plugins/voice/README.md) installed, Drey listens itself, on your computer.

## Who takes part

```mermaid
flowchart TB
    ED["inlineSpellcheck<br/>in the editor"] --> CW["collectWords<br/>which words are prose"]
    ED --> SS["SpellcheckService<br/>window, remembers verdicts"]
    SS --> LD["language detection<br/>per paragraph"]
    SS -->|IPC| MS["SpellcheckService<br/>main process"]
    MS --> WE["WorkerSpellEngine"]
    WE --> TH["a worker thread<br/>dictionaries and nspell"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `inlineSpellcheck` | when to check, which part of the note, what is underlined | whether a word is right |
| `collectWords` | what counts as a word of prose | |
| the language detection | which dictionary a paragraph is checked with | |
| `SpellcheckService` in the window | which questions need not be asked again | |
| `SpellcheckService` in the main process | which dictionaries and personal words apply | how a word is looked up |
| the spell engine (`WorkerSpellEngine`) | where the lookup runs, and the lookup with its suggestions | |

## Checking

```mermaid
sequenceDiagram
    participant E as Editor
    participant C as inlineSpellcheck
    participant W as SpellcheckService (window)
    participant M as main process and worker
    E->>C: text changed
    C->>C: wait 400 ms, collect words
    C->>W: words, per language
    W->>M: only the words not yet known
    M-->>W: the wrong ones
    W-->>C: verdicts
    C->>E: underline, unless the text has moved on
```

The editor of a note checks in live and source mode, not in View and not in a read-only note.

**What is left out:** frontmatter, inline code and fenced code, with backticks or `~~~` (code that is only indented is checked), HTML, wiki links and link targets, `#tags`, addresses, formulas, footnote and emoji codes, single letters and words in capitals only. The parts of a word with hyphens are checked one by one.

**Long notes:** up to 60,000 characters the whole note is checked. Above that only what is on screen, and again when you scroll. A code block that begins above the screen is then not recognised as code.

**The language:** a paragraph of fewer than six words, one whose language cannot be told, or one in a language without a dictionary is checked with the language from Settings. You can switch the detection off.

**Correcting:** a click on an underlined word opens a small box with suggestions, which are computed only then, and two ways to accept the word: into the list for this language, or into your personal words for all languages. When you edit a flagged word, its line goes at once, and the next check underlines the word again if it is still wrong.

## Dictionaries

German and English come with Drey. You can add your own, as a pair of `.dic` and `.aff` files. Personal words are kept in Drey's configuration, not in a vault.

German builds long words from short ones, and the lookup library does not know these rules. So Drey accepts a word that splits into up to three known parts of at least three letters, with the usual German joining letters. It does so in every language, and it also accepts compounds that nobody would write. That is meant: silence is the lesser error.

Reading the German dictionary takes about half a second. That is why it runs in a **worker thread**: the main process, which also serves files and the window, does not stand still meanwhile. If the worker cannot start or dies, the check moves into the main process for the rest of the run and works as before, only with that pause.

### What is remembered

| Kept | Built | Thrown away |
|---|---|---|
| The read dictionary, in the worker | at the first check in a language | when the spelling settings or a personal word change |
| Verdicts in the worker, up to 100,000 | per word asked | with the dictionary |
| Verdicts in the window, up to 50,000, and suggestions, up to 5,000 | per word asked | all at once when full, and when you change the settings or add a word |
| The language of a paragraph, up to 2,000 | at its first check | all at once when full, and on a settings change |

All of it is in memory only. A request that fails is not remembered and is asked again at the next pause; words already known to be wrong stay underlined. A dictionary that cannot be read gives no underlines. A toast says so once, and no verdict is kept; the file is read again at a check 30 seconds later or when Settings opens. Settings shows the error of such a dictionary.

## Dictation

The message box of a chat has a microphone button on Windows.

**With Windows.** A click puts the caret into the box and asks the main process to press `Win+H`. From there on Windows owns it: its small dictation bar appears, and what you say arrives as typed text. Drey never receives the sound; whether a service outside your computer hears it is up to Windows. Nothing is sent to a model until you press Enter.

If the key press cannot be made, a line in the message box says so. On other systems the button is not shown. A plugin can offer the same button (`api.dictation`). In a note you press `Win+H` yourself, with the same result.

**With the plugin Voice.** A press opens the microphone as soon as the recognition is loaded. The words appear where the caret stood while you speak. Another press, `Esc` anywhere in the chat, or typing gives the microphone back; the last words still arrive. `Enter` sends the message once the last word is there.

```mermaid
sequenceDiagram
    participant U as You
    participant C as ComposerListening (base)
    participant P as PagePermissions (main process)
    participant V as Voice
    U->>C: press the microphone
    C->>P: somebody dictates
    P-->>C: allowed, or Windows refuses
    C->>V: start
    V-->>C: state, loudness, words
    C->>C: write the words into the field
    U->>C: press again
    C->>V: finish
    C->>P: nobody dictates
    V-->>C: the last words, the end
```

`ComposerListening` draws the state and writes the words. It keeps the place of the words while you type around them. When you go to another chat in the middle, late words go into the draft of the chat you said them in. `PagePermissions` lets the page of the main window open the microphone only between the two messages. The sound goes to a process on your computer that recognizes it, and is kept nowhere ([ADR-0182](../../09_architecture_decisions/0182-drey-listens-with-a-recognition-program-of-its-own.md)).

**In a conversation** by voice the plugin presses for you: `ComposerTalk` lets it turn the microphone on and off, send what stands in the field after a pause, and say what the empty field shows. It tells the plugin when you press the microphone, type, select or send, and whether the chat rests, works or waits for you. The plugin sees neither the field nor a card ([ADR-0185](../../09_architecture_decisions/0185-a-pause-sends-in-a-conversation-by-voice.md)).

The chat of Mission Control, Crew's web page, is different: it uses the speech recognition of your browser.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Only Drey's checker runs, Chromium's stays off | Two sets of red lines would contradict each other | *nothing* |
| Words come from `collectWords`, not from the raw text | Markdown is not prose | `spellcheck.spec.ts` |
| An answer for text that has changed is dropped | Its positions no longer fit | `spellcheck.spec.ts` |
| Sound is never written to disk, and neither sound nor recognized words go into a log | What you say is nobody else's | *nothing* |
| The microphone can be opened only while somebody dictates, and only by the main window's own page | Any other page or a mistake could otherwise listen | `page-permissions.spec.ts` |

## Where a change goes

- Something else that must not be checked: `shared/spellcheck.ts`.
- When and what the editor checks: `inlineSpellcheck`.
- How a word is judged: `electron/spell-engine.ts`.
- What the message field shows and writes while you dictate: `composer-listening.ts`.
- What a conversation by voice may do in the field: `composer-talk.ts`; when a card counts as open: `screen-state.ts`.
- What a page of Drey may ask of Chromium: `electron/page-permissions.ts`.
