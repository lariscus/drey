# 0187. One voice reads German and English with a program of Drey's own, over pipes and on the graphics card

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the voice beside the present ones and not instead of them, its own file for his own voice, Anna for everybody else; the program and its limits were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

An answer often has German and English in one sentence. Pocket TTS has a model for each language, and
the German one says English words wrong. The model Qwen3-TTS speaks both in one voice, and it speaks in
the voice a small file describes. It needs a strong graphics card: 3 GB of its memory, and without one
two to five seconds for one second of speech.

The free program for this model, qwentts.cpp, comes with a server. It has no key and answers every web
page the user opens, so any page could let sentences be said in the user's own voice. Drey does not
start another program without a decision ([ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md),
point 9).

## Decision drivers

**Must**

- No other program and no web page can use the voice.
- The words and the file of a voice reach nobody but the program that speaks, and no log.
- The program ends with Drey, however Drey ends.

**Weighed**, most important first

- The first sound comes at once, and silence too.
- What Drey has to keep up is little.
- A computer without such a card reads as before.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A program of Drey's own:** one source file over the library, spoken to over pipes | B | **The server of qwentts.cpp:** on a port of this computer, with a guard in front | C | **Its command line program:** one line in, sound out |
|---|:-:|---|:-:|---|:-:|---|
| Sound and silence at once | **★ 5** | The model stays loaded, a sentence can be stopped | 4 | The same, but a stop is a closed connection | 1 | A stop ends the program, and the next sentence loads the model again |
| Little to keep up | 3 | About 550 lines of C++ and a build of its own | 2 | A change to somebody else's server, and the same build | **★ 5** | Nothing |
| Others read as before | **★ 5** | It is one more voice | **★ 5** | The same | **★ 5** | The same |
| **Total** | **★ 13** | | 11 | | 11 | |

## Decision

Recommended: A. Drey has a small program of its own, `drey-voice`, over the library of qwentts.cpp. It
speaks with whoever started it and with nobody else.

*Sound and silence at once* decided against C, the first *must* against B.

1. The program takes requests from its standard input and gives sound to its standard output. It opens no
   port and no file but the model. It ends when its input closes, so it does not outlive Drey.
2. Its source and its build lie in the repository of Drey. GitHub builds it from sources fixed by their
   commit. It comes under the rules 1 to 7 of
   [ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md), with a list of its own.
3. The model stays loaded until five minutes after the last sentence. It is loaded when an answer is on
   its way that will be read, and not while less than 3.5 GB of the card are free, unless nothing else
   can read.
4. It needs a card of NVIDIA or AMD with 6 GB of its own. Drey reads that from the registry before anything
   is fetched, and measures the card once with a sentence. One that needs more than 0.6 seconds for a second
   of speech is not used. The program needs a processor with AVX2, as most since 2015 have. Drey cannot
   ask for that before the download; without it the program does not start, and the page says so.
5. A voice is a file of 8,192 bytes. One in the user's model folder can be chosen like any other voice. Drey
   reads it, hands it to the program and keeps no copy. It names it in no log. Drey makes no such file and
   takes no recording for one.
6. Where the voice fails, cannot say a sentence, falls behind while it reads or is not ready in time, Pocket
   TTS reads. Each but the last is told once.
7. Another model, another program or a way for others to use this voice is another decision.

## Consequences

- 2.4 GB lie on the disk. While it reads, 3 GB of the graphics card are taken, which a language model on the
  same card may miss.
- Whoever has the file of a voice can let any sentence be said in it. It lies where the user put it, and
  every program of the user can read it.
- The program is not signed, as Pocket TTS is not. Drey is the one that keeps it up: a new version of the
  library is a new build and a new list.
- The library is not walled in: it has the rights of the user.
- Pocket TTS stays. It is the voice for a computer without such a card, and the one that goes on after a
  failure. Without it a failure ends the reading.
- The limits of 6 GB and 0.6 seconds come from one computer, with a card of NVIDIA. No card of AMD was tried.
- Which language a sentence has is decided by lists of words. A sentence taken for mixed is read less
  evenly; a foreign word that is not known sounds like the rest of its sentence.
