# 0215. A page outside Drey shows the same chats with Pia, answered by the one engine, without Drey's own tools for notes and code

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: Pia answers on the phone too while Drey is open, and notes and code stay closed to her there; what a ticket shows may be read there. The rest was worked out on that |
| **Supersedes** | none. Settles for the Assistant what [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) left open |
| **Superseded by** | none |

## Context

A plugin can serve a page of its own to a paired phone. The owner wants to go on there with what he talked about with Pia at the desk, and the other way round. Drey itself serves no page and does not have to.

The phone is not the desk. It is carried around and lost, it stands on another network, and nobody sits before the window in which Drey asks for a yes. A line that breaks makes a page send a message again.

## Decision drivers

**Must**

- What the owner writes on the page is his own word, and nothing the page adds is.
- Drey's own tools for notes and code are closed to a message from the page, whatever the plugin does. What the tool of a plugin answers follows that tool's own rule and marks.
- No message is lost, and none is answered twice, over a restart too.

**Weighed**, most important first

- One truth: the same list, the same turns, the same rules.
- Little that a plugin can get wrong.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The plugin keeps chats of its own** for its page | B | **The plugin gets the parts**: chat notes, the start of a turn, the cards | C | **The Assistant hands over its chats** as one small interface |
|---|:-:|---|:-:|---|:-:|---|
| One truth | 1 | Two lists, two engines | 4 | One store, but each plugin reads it in its own way | **★ 5** | One list and one engine |
| Little to get wrong | 2 | Every rule once more | 2 | The rules of notes, cards and repeated messages lie with the plugin | **★ 5** | They lie in Drey |
| Little to build | 2 | An engine | 3 | Little in Drey, much in the plugin | **★ 4** | A holder in the Assistant, a thin page |
| **Total** | 5 | | 9 | | **★ 14** | |

**Ruled out:** a page that Drey serves itself. It would open a port in Drey, and the plugin has the page, the pairing and the way there.

## Decision

Option C.

1. **`ctx.chats` (SDK 1.276) is the whole interface**: the state, the list, one chat, send, stop, seen, a click on a card, and news of changes. The Assistant holds the chats, as it holds those of the things. A plugin names only things of its own ability and only chats of the list. While nobody holds them, the state says that the Assistant is off.
2. **A message goes the way of a window's**: as a turn of the Assistant's responder, marked `remote` by Drey. Turns in one chat run one after the other, wherever they come from. A window that shows the chat reads it again.
3. **Drey takes away what stays on the computer**, at the place where the tools of a call are put together (`MainChatOptions.away`), so nothing the Assistant or a plugin says can bring it back:
   - the tools of the vault and of the repositories, the tool groups of plugins, and filing a report;
   - tasks, because they are lines in notes;
   - templates, because they are notes;
   - his web tabs and the operation of pages, because their release needs the screen;
   - the servers he connected, because Drey does not know what they reach, and they can reach his files.
4. **What Drey's own tools read of notes and code in an earlier turn is not sent again.** What a plugin's tool answered goes along by the marks of its files, as at the desk. The words of the answers stay: they are the chat he sees on the page.
5. **The web search and the reading of a page work.** What Drey would have to ask in its window does not run. Pia hears why, and that *Always allow* opens it for the page too.
6. **She says "not from the phone", never "I cannot".** The prompt names what works only in Drey.
7. **An ability hears that a call is `away`** and decides by its own rule what it answers then: Drey does not know what its text is. The marks of the files in it hold as at the desk. A tool says whether its card may be pressed on a page (`AbilityTool.away`). Without a word it can only be put away there, and Drey refuses the press.
8. **Private holds as at the desk.** A chat that read something *Private* stands in the list and is shown whole. It is answered only by a connection that may read *Private*; otherwise the page gets that sentence. The private part of her memory stays out of every message from a page.
9. **Each message has a key.** The same key joins the turn that runs. The Assistant notes the key before the turn and the place in the chat as soon as the question stands there. After a restart it answers from the chat: the message was answered, or it stands there without an answer, or nobody knows. It never begins such a turn again. A message of which nothing stayed in a chat may be sent anew with its key. One that failed and could not be taken out, because the note changed meanwhile, counts as standing there.
10. **The page gets little**: words, what abilities did, their things and their cards without the input. It gets no reasoning, no step of another tool and no error of a model, because these can name notes.
    - **Of a file it gets the bytes, by an id Drey gave it in that chat** (`OwnerChats.file`), never by a path: the pictures and documents that an answer written at the desk shows, names or made, and the PDFs that came from a page. Drey reads the chat again for each and judges the file where it really lies. *Private* is open, for the page is his own device, as in point 8. An answer to a message from a page brings no file that no desk answer named: whoever holds the phone could make her write any path.
11. **One chat has one Stop, from either side.** The page ends a turn of a window, and a window shows a turn of the page and ends it. The words go back to where they were written.
12. **A picture from the page is an attachment of the chat.** The Assistant keeps it beside the chat, as one that he pastes at the desk. The same rules judge it, and the same words name one that the model did not get. A PDF goes the same way. She reads it with `vault_read` and `vault_look`, which Drey leaves her for the PDFs from a page in that chat and for no other file.

## Consequences

- With Drey closed the plugin answers for itself: Pia runs in Drey.
- The chats are those of the workspace in front. If he switches it at the desk, the page shows other chats.
- An answer can quote a note that was read at the desk, and the page shows it. Who has the paired phone reads the chats.
- A chat with a session at the provider starts a new one after a message from a page.
- A plugin that hands over as his word what he did not write acts in his name. Drey believes it ([ADR-0044](0044-runtime-plugin-system.md)).
- If Drey ends in the instant between the note of the key and the question in the chat, the page can only say that it does not know.
