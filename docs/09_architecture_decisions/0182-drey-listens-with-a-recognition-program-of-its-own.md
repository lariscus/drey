# 0182. Drey listens with a recognition program in a process of its own, and the window gets the microphone only while somebody dictates

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the recognition runs on this computer with Nemotron, dictating comes first, the microphone of the message field is taken over; the process and the rule for the microphone were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The microphone of the message field presses `Win+H`, and Windows writes down what is said. Whether the
voice leaves the computer is up to Windows. The owner wants to dictate, and later to talk with the
Assistant, with a recognition that runs here.

That takes three things Drey did not have. It opens the microphone in its main window; that window had no
rule of its own, and Electron grants every request where nobody answers. It runs a second program of
somebody else, which [ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md) asks a decision for. And
that program is a library, not a program with an input and an output: it is loaded into a process, and with
its model it takes 0.8 to 1.1 GB of memory there.

## Decision drivers

**Must**

- The sound stays in the memory of this computer. No file, no log and no other program gets it. The
  recognized words go into the message field and no log.
- The microphone is open only after a press and only while a sign in the window says so.
- Nothing from a file that was not checked is ever started.

**Weighed**, most important first

- A crash or the memory of the recognition does not hurt the process that saves notes.
- The words come while one speaks.
- What it adds to Drey is little.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A process of its own:** Electron starts it, the library is loaded there | B | **A thread of the main process:** the library in a worker | C | **In the window:** the recognition as WebAssembly |
|---|:-:|---|:-:|---|:-:|---|
| A crash hurts nothing | **★ 5** | The process ends, the words so far stay | 1 | A crash of the library ends Drey | 3 | The window is gone with what is not saved |
| Words while one speaks | **★ 5** | About a second behind | **★ 5** | The same | 2 | Slower, and no build of this model is known |
| Little added | 3 | A process, its messages and its end | **★ 4** | A thread and its messages | 3 | Another build of the library, a wider policy for the page |
| **Total** | **★ 13** | | 10 | | 8 | |

## Decision

Recommended: A. The recognition is loaded in a process of its own, as the shells of the terminal are
([ADR-0122](0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)).

*A crash hurts nothing* decided against B and C.

1. The plugin Voice brings sherpa-onnx and the model Nemotron under the rules 1 to 7 of
   [ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md), with a list of its own. The archives are unpacked by Drey itself, by code of its own for bzip2 and tar and
   without another program. Only listed entries are written, under Drey's names, each checked by its size
   and its SHA-256. The files of the library are checked again before their first start in each run of Drey.
2. The library is loaded in the recognizer's process and nowhere else. That process gets a small
   environment, and what it writes to its outputs is not read. It ends five minutes after the last sound.
3. The window opens the microphone, and hands the sound to the main process, which hands it on to the
   recognizer. It lies in memory until it is recognized. Neither sound nor words are logged. Words that
   were not sent yet are a draft like typed ones, which the window keeps in its own store on the disk.
4. Drey answers every request of its pages for a permission. The microphone is granted to the main
   window's own page alone, without a camera, and only between the press and the end of a dictation. The
   clipboard, the notices of the system and a video over the whole screen stay granted to Drey's own pages.
   Everything else is refused. The window of Drey Service, a program of its own, gets nothing at all. The
   pages of the Browser panel keep the rules of their own.
5. When a dictation ends, however it ends, the microphone is given back to the system and not only muted.
   It ends by a press, `Esc`, typing, another chat, a hidden window, a locked computer, a minute without a
   word, a lost microphone, or the end of the recognition or of the plugin. A recognition that gives no
   sign for ten seconds after that is ended, so that a stuck one does not hold the next dictation.
6. A plugin offers a recognition (`conversations.registerDictation`), and the message field draws its state
   and writes its words. The plugin never sees the field. Without an installed recognition the microphone
   presses `Win+H` as before.
7. A plugin that brings another library for the main process, or another reason to open the microphone, is
   another decision.

## Consequences

- The words go where typed ones go. With a model on the web they leave the computer once the message is
  sent.
- 485 MB are loaded and 707 MB stay on the disk. Meanwhile about 1.2 GB have to be free.
- The library calls Windows itself and is not walled in: it has the rights of the user. That it opens no
  connection was not proved, only that it needs none.
- Nemotron came with no licence text in its archive. The page names the program, the model and their
  licences; the texts are not part of Drey, as Drey does not hand the files on.
- A page or a plugin that asks for something not named here is refused without a word. A new use of
  Chromium's permissions needs a line in the rule.
- Only Windows on an ordinary processor is on the list.
