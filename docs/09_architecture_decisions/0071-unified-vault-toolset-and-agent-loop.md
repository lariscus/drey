# 0071. The tool loop, the vault tools and the Assistant's prompt are each built once

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-13 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0069](0069-agentic-vault-exploration.md) |
| **Superseded by** | none |

## Context

A tool is a function that a language model asks Drey to run, such as a search
or a change to a note. The tool loop sends the request, runs the tools the
model asks for, returns the results and repeats until the model answers in
text. A vault is a folder of notes.

The Assistant's use of tools was unreliable, and a reading of the code showed
that there was no design.

- **Two families of tools did the same job**, with different arguments and
  answers. One list of tasks existed twice.
- **No tool changed part of a file**, except a special one for live edit, a
  mode that wrote into the open note while the model worked. Reading had no
  range, no line numbers and no limit.
- **The switches were an offer, not a rule.** A tool that was left out of the
  list still ran if the model named it.
- **The loop failed on the first slip.** It existed twice. A failing tool ended
  the whole question, arguments were not checked, and at the last round the
  answer was empty while the changes stayed on disk.
- **The system prompt was a chain of notes.** Some named tools that the model
  did not have, and some contradicted each other.

## Decision drivers

**Weighed.** No order of importance was recorded.

- One behaviour and one implementation for all callers.
- A model, also a small one, can use the tools correctly and correct a mistake.
- No text of the owner is lost or changed unseen.
- A failed call or a full budget does not lose the question.
- No extra dependency.

## Options considered

The tools.

| Driver \ Option | A | **One set** for the Assistant and for programs connected to Drey | B | **New tools for the Assistant only** |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: one way to read and write | – | Not chosen: two families for good, although no connected program would break |

The form of a change to part of a file.

| Driver \ Option | A | **Exact search and replace** that must match once | B | **Unified diff**, the format of patch files |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: fails loudly when the text is not there | – | Not chosen: models get line numbers and headers wrong |

How arguments are checked.

| Driver \ Option | A | **Own shallow check** | B | **A JSON Schema library** |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the mistakes that happen are simple, and the message speaks to the model | – | Not chosen: a dependency, and messages written for programmers |

How a tool sees and changes an open note.

| Driver \ Option | A | **Ask the window** at the moment of the call | B | **A copy of open texts** in the main process | C | **Write the file** and let the tab reload | D | **Keep the live edit tools** |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: one owner of the text | – | Not chosen: two owners that can disagree | – | Not chosen: a tab with unsaved text ends in a conflict | – | Not chosen: a second edit tool for the same operation |

What happens at the end of the round budget, and when a server refuses tools.

| Driver \ Option | A | **A closing round**, and a new prompt without tools | B | **A higher limit** | C | **Keep the reply** to the prompt that named the tools |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the question ends in an answer that fits | – | Not chosen: only moves the point where the question is lost | – | Not chosen: saves a request, but announces lookups that cannot happen |

Where the tools for reading code live (the code repositories of a workspace).

| Driver \ Option | A | **In the core, as a second set** | B | **In the tickets plugin** | C | **As vaults** for the vault tools |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: they work in an installation with notes only | – | Not chosen: they would be missing without the plugin | – | Not chosen: no text search in code, no history, no list of denied files |

## Decision

Drey has one tool loop and one set of vault tools for all callers, and the
Assistant builds its system prompt in one place. A tool runs only where it was
offered, and the prompt names a tool only when it goes along with the call.

What follows for everybody who builds on it:

**The loop**

- The two HTTP connections ([ADR-0047](0047-llm-provider-abstraction.md)) and
  the engine of Crew run the same loop. It is shared code that reaches a model
  through a small interface the caller fills in. Pia's turn through a
  command-line program keeps the same rules in a second place
  (Crew's decision 0128).
- Arguments are checked before a tool runs. An unknown name, a wrong argument
  and a failing tool come back to the model as a text that starts with
  `Error:`. A cancel ends the question and reaches a running tool.
- A long result is cut, with a line that says so. A reply that the output limit
  cut off runs none of its calls. A call written into the reply text is read,
  if it names an offered tool.
- For the Assistant the owner sets the number of rounds (12 at first). After
  the last one the model is asked once for an answer without tools. Pia has no
  such limit; a call that keeps returning the same result is not run again. A
  turn whose tools ran is kept even if the model then says nothing.
- A server of the OpenAI dialect that refuses tools on the first request is
  asked again without them. The Assistant then uses a prompt that names none.
- A tool can end the turn with a fixed sentence that the model cannot add to.

**The vault tools**

- The tools list, search, read, edit, write, move and delete. Comments on a
  note have tools of their own. The same code serves the Assistant, plugins,
  programs on Drey's server ([ADR-0021](0021-mcp-vault-server.md)) and the
  agents of Crew ([ADR-0094](0094-vault-mcp-served-by-drey-service.md)). A new
  vault ability goes into this set.
- A search reads the files and keeps no index of its own, so each hit has a
  line number. Only a filter by tag uses the index of the Tags plugin. There is
  no search by meaning
  ([ADR-0143](0143-the-model-searches-the-vault-itself.md)).
- An edit is an exact replacement and changes nothing unless all of its parts
  match. Writing a whole file must say whether it creates, overwrites or
  appends.
- A call reaches the vaults its caller names, and a file it hands along, such
  as the attached note. In a workspace the access rights also decide
  ([ADR-0130](0130-the-gate-of-pias-access.md),
  [ADR-0141](0141-one-read-point.md)).
- The write rule is *off*, *ask* or *write at once*. A change by the Assistant
  to an existing Markdown note in a vault waits as a suggestion. A change to an
  existing diagram is written at once, also under *ask*, and the version before
  it is kept so that the owner can restore it
  ([ADR-0124](0124-pia-s-changes-are-tracked-changes.md)). A deletion is always
  asked. With writing off, the attached note can still be changed: a saved
  Markdown note gets a suggestion, any other attached text is asked first.
- The Assistant does not list, search or change Drey's own folders for chats
  and drafts.

**The open note**

- In Drey's app a tool asks the window for the text of an open tab. Reading
  sees that text, and a change is made in the tab. A tab that was never saved
  is changed in the editor only.
- Where a model has no tools, or for a note that the tools do not take, such as
  a file outside all vaults, the model answers with the new document as a block
  in its reply.

**The prompt**

- What one tool does stands in its description. The prompt holds the rules that
  cut across tools. Older tool results are shortened when a conversation is
  sent again. The chat note keeps them as the model got them.

**Reading code**

- A second set of tools lists, searches and reads the code repositories of the
  open workspace and their history. It only reads, leaves out secrets and
  denied files and has no switch, because it sends nothing anywhere but to the
  model that asked.

## Consequences

- A mistake of a model is handled the same way everywhere.
- One set of tools has to fit different hosts, so a call carries many options.
- The loop has to fit the weakest server, with fallbacks for written calls and
  missing tool support.
- A server that refuses tools costs one more request per model and session.
- Connected programs had to change with the new tool set: a search, a write and
  a read take other arguments or answer differently than before.
- With no window, or no answer from it, a tool works on the file on disk and
  does not see unsaved text.
- The Assistant waits without a time limit for the owner to confirm a change to
  the text of a note. Questions about a move or a deletion, and those for
  connected programs, end with no after two minutes.
