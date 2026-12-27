# 0185. In a conversation by voice a plugin sends what stands in the message field, and never answers a card

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: a pause of two seconds sends, only a press interrupts, a card or an approval is never answered by voice; who holds the conversation and how a pause is measured were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

With [ADR-0182](0182-drey-listens-with-a-recognition-program-of-its-own.md) the owner dictates into the
message field and sends himself. He wants to talk: a pause sends, the answer is read aloud, and the
microphone goes on again.

So something other than a key or a press sends a message. Until now a plugin could neither send what stands
in the field nor see whether the chat works, and it saw no card and no dialog. A word that was heard wrongly
could reach a question that deletes something.

## Decision drivers

**Must**

- Nothing that approves or changes something is answered by voice.
- No message goes out without its last words, or after the user began to correct it.
- The microphone is on only while its sign in the field says so.

**Weighed**, most important first

- A plugin learns as little as possible of the chat.
- The voice can be replaced by another without touching the conversation.
- What it adds to the core is little.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The plugin holds the conversation, the core the field:** it asks to listen, to send and to show, and hears three states | B | **The core holds it:** it knows pauses, a voice and a recognition | C | **The plugin gets the field:** it reads the text, sends any text, sees the messages |
|---|:-:|---|:-:|---|:-:|---|
| A plugin learns little | 4 | Whether the chat rests, works or waits, and no word of it | **★ 5** | Nothing new | 1 | All of it, a *Private* chat too |
| Replaceable voice | **★ 5** | Both are the plugin's | 3 | The core needs an interface for a voice as well | **★ 5** | As A |
| Little in the core | **★ 4** | One call with its listener | 2 | Settings, pauses and long work in the core | **★ 4** | A wide interface, little behind it |
| **Total** | **★ 13** | | 10 | | 10 | |

## Decision

Recommended: A. *A plugin learns little* decided against C, *replaceable voice* and *little in the core*
against B.

1. A conversation begins with a press of the user's, in the chat on screen (`ScreenTalk.begin`). The plugin
   says when the microphone goes on, when what stands in the field is sent, and which words and how much of
   the ring the field shows. The core does each of these as if the user did it, and ends the conversation
   with `Esc`, a press on the microphone while it is on, another chat or the end of the chat.
2. The plugin hears one of five states: the chat rests, works, a card waits, a dialog waits, or the user
   chooses in a menu of the field or in what it opened, such as the system's file dialog. It hears no word
   of a card and has no call that answers one. While one of the last three lasts, the plugin keeps the
   microphone off. A dialog is every one that holds the keyboard; a card counts until the user sends another
   message.
3. A message whose last words are still to come goes out with them. Typing, a click or a selection in the
   text, a card and the end of the conversation take that back.
4. A pause is counted in the sound, from the last loud tenth of a second, and not from when words arrive.
   Where something else stays loud, or the voice is too quiet, it is counted from the last word, in the sound
   the recognition has worked through. Without a word nothing is sent.
5. The microphone is off while the chat works and while the voice reads. To interrupt, the user presses it.
   After more than two minutes of work it does not go on by itself.
   One window listens at a time: a conversation or a dictation in another window ends the one before.
6. The conversation knows of the voice only that it reads, when it is done and that it failed.

## Consequences

- Words that were understood wrongly go out after two seconds. The pause can be made longer, or left to
  *Send*.
- A plugin with a recognition can send any text in the user's name while a conversation runs. The field
  shows it before, and the user can end it at any time.
- A dialog the user opens himself, such as the palette, turns the microphone off as well.
- The core cannot see into a card a plugin draws, so it counts as one that asks. A quiet one has to say so
  (`ConversationCard.asks: false`); until it does, the microphone stays off beside it.
- Interrupting by speaking is another decision. It needs a microphone that does not hear the voice.
