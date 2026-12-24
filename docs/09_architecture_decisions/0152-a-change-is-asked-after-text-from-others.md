# 0152. After a conversation has read text from others, every change of the vault is asked

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A web page, a mail that was exported into a folder, or the answer of a foreign
tool server can contain instructions. A model cannot reliably tell them from the
words of the owner. It then changes notes because a stranger wrote so.

The owner can let models write without asking. That trust is meant for his own
requests. The marks *Private* and *Deny*
([ADR-0141](0141-one-read-point.md)) do not help here: they decide what a model
may read, not whose words it read.

The owner decided on 2026-12-24: a folder can be marked as holding text from
others, and after a turn has read from it, or from the web or another external
source, a write into the vault is asked. Opening a folder asks nothing. This
record adds how long that lasts, what counts, and where it is decided.

## Decision drivers

**Must**

- No tool sets or removes the mark.
- Nothing judges a text by its words: no classifier, no model, no filter.
- What a model may read does not change.

**Weighed**

- An instruction read earlier in a conversation does not act later unasked.
- Few questions while nothing foreign was read.
- One place decides, for every caller of the note tools.
- Little that is new to explain.

## Options considered

5 meets the driver fully, 1 hardly.

How long it lasts:

| Driver \ Option | A | **The turn** | B | **While the text is still sent along** | C | **The conversation** |
|---|:-:|---|:-:|---|:-:|---|
| An earlier instruction does not act | 1 | The next message sends it again | 3 | An answer or summary built on it stays | **★ 5** | Nothing is forgotten |
| Few questions | **★ 5** | Ends with the turn | 3 | Ends at an unseen moment | 2 | Only a new conversation ends it |
| Little that is new | 4 | One rule | 1 | Drey must track every passage | **★ 5** | The same as for *Private* |
| **Total** | 10 | | 7 | | **★ 12** | |

**Ruled out:** a question when a marked folder is opened, and an answer that
holds for the rest of the conversation. The first was turned down by the owner,
the second would allow what a later page asks for.

## Decision

After a conversation has read text from others, the note tools ask the owner
before every change of the vault, whatever the settings for writing say. The
question names what was read.

**What counts as text from others**

- the results of a web search, a fetched page, and every result of a connected
  foreign tool server;
- what a tool group of a plugin brings, if the plugin says that it comes from
  outside;
- a file in a marked folder, however it is read: by a tool, attached, or as code
  of a repository. A listing or a search that shows something of the folder
  counts, because a name or a passage is text too;
- an attached file that lies outside every vault;
- a prompt file of the owner in a marked folder, once it rides along with a
  message;
- the saved record of a conversation that read some.

What the owner types or pastes does not count: Drey cannot know who wrote it.
Neither do his unmarked notes. The names and descriptions of a connected
server's tools do not count either: the owner connected it himself, and every
message with the web switched on would be asked otherwise.

**The mark**

- It lies on a folder and covers everything below it. It stands in the workspace
  file beside the marks for reading and says nothing about reading.
- The owner sets it in the menu of the folder or in the settings of the
  workspace. No note tool changes that file.
- The marks of every workspace count, not only those of the open one. A mark
  follows its folder like the others.
- If the list cannot be read, every folder of that workspace counts as marked.

**How long it lasts**

- As long as the conversation, like the binding to *Private*. It is written into
  the conversation's note before the model gets the text, which is kept back if
  that fails. It stays when the text was cut from
  what is sent, when the folder is unmarked, and when the turn failed.
- A new conversation starts without it.

**What is asked**

- Creating, changing, moving, renaming and deleting, and comments. There is one
  question for one change, also where another rule asks as well.
- A suggestion is not asked before it is made. It changes no note until the owner
  accepts it, and its reason names what was read.
- An order that a conversation hands to Crew, and a change in another program
  such as Blender: the owner sees everything that would be handed on.
- A plugin's tool that changes something and that Drey would run unasked is asked
  for each call.
- Where nobody can be asked, the change is refused, and the model is told why.
- No answer counts for the next change.

**Who is covered**

- One place in the note tools decides. The caller hands in what its conversation
  has read before and is told what a call read.
- Drey's MCP server does not see the conversations of the programs connected to
  it, only what they read through Drey. What one of them read counts for all of
  them until Drey ends. What a program read by itself is unknown to Drey.

## Consequences

- An instruction in a page or a mail can still mislead an answer. It cannot change
  a note without the owner's click.
- A conversation that searched the web asks for each change from then on. For
  work without questions the owner starts a new one.
- A note written with his consent carries no mark. If he lets a page be copied
  into his notes, a later conversation reads it as his own text.
- A program connected to Drey is asked even where the owner lets programs write
  without asking, if any program read a marked folder since Drey started.
- A plugin that keeps conversations of its own must keep what was read and hand it
  in again. One that does not is asked only for what the same request read.
- What a foreign tool server or a program changes by itself is not covered.
