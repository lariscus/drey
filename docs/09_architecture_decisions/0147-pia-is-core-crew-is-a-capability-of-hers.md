# 0147. Pia and the workspace memory are core, and a plugin adds a capability to her

| **Status** | Rejected |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Pia is the owner's personal assistant in Drey. Crew is the plugin whose agents
work on tickets. It has moved into a repository of its own.

[ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md) put Pia into Drey's
main process on a small core. What was built is the other way round: Crew's
plugin holds her memory, her journal and her instructions and lends her to Drey
through the plugin SDK, Drey's interface for plugins. Her files lie among the
profiles of the agents. Without Crew she is a short built-in text that remembers
nothing.

There are two memories. *Her memory* is what she knows about the owner. The
*workspace memory* is what was learned in one workspace, and she shares it with
the agents (Crew's decision 0127). That decision says that the workspace memory
belongs to Crew and that there is none without it.

The owner switched Crew off and found no memory. He wants an assistant who keeps
things, acts by them and is shaped by him. He put the border in one sentence: Pia
is core, and her capability to steer a crew, the management of that crew and its
display are what the plugin does. He also decided that the workspace memory goes
into the core and that Crew reads and writes it too.

Agents work in Drey Service, the background process, also while Drey is closed
([ADR-0092](0092-drey-service-the-shipped-background-process.md)). So two
processes will write the workspace memory.

## Decision drivers

**Must**

- The owner's memories, instructions and chats survive the change.
- The marks *Private* and *Deny* are decided by the core for every reader
  ([ADR-0141](0141-one-read-point.md)).

**Weighed**

- Pia is whole without Crew.
- One person: the same Pia with and without Crew.
- Crew changes and is released without a release of Drey.
- A wrong or planted memory is seen and undone.
- She learns without work for the owner.
- Little work.

## Options considered

5 meets the driver fully, 1 hardly.

Whose Pia is:

| Driver \ Option | A | **Crew lends her:** as today, with a memory view in Drey | B | **Two of her:** a small Pia in Drey, the full one in Crew | C | **She is core:** a plugin registers a capability |
|---|:-:|---|:-:|---|:-:|---|
| Whole without Crew | 1 | A list to look at, no memory in use | 4 | Memory, but built a second time | **★ 5** | Everything but the crew |
| One person | 3 | One with Crew, none without | 1 | Two memories that drift apart | **★ 5** | One builder of what she knows |
| Crew released alone | 2 | A change of hers needs Crew | 3 | Two places to change | **★ 5** | Crew changes only what is Crew's |
| Little work | **★ 5** | One page | 3 | A second small core | 1 | Files move and the interface turns |
| **Total** | 11 | | 11 | | **★ 16** | |

How a line about the owner gets into her memory:

| Driver \ Option | A | **Always a card:** he confirms each line, as today | B | **Always at once:** she stores what she likes | C | **His words at once:** the rest is a proposal |
|---|:-:|---|:-:|---|:-:|---|
| Wrong lines seen and undone | **★ 5** | He reads each before it counts | 1 | A sentence of a web page can become a rule | 4 | Only his own message passes, and a row shows it |
| Learns without work | 1 | The line waits on a card | **★ 5** | No step | 4 | A step only for what she concluded |
| **Total** | 6 | | 6 | | **★ 8** | |

How two processes write the workspace memory. *Safe* and *there while Drey is
closed* follow from the decision that Crew writes too.

| Driver \ Option | A | **All through the service** | B | **The service collects:** Drey writes when it runs | C | **Same code in both, one lock** |
|---|:-:|---|:-:|---|:-:|---|
| Safe | **★ 5** | One process | 4 | One writer, one list to empty | 4 | Rests on the lock |
| Whole without Crew | 1 | No service without a part | **★ 5** | Drey writes | **★ 5** | Drey writes |
| There while Drey is closed | **★ 5** | Yes | 1 | The next agent does not see it | **★ 5** | Yes |
| **Total** | 11 | | 10 | | **★ 14** | |

## Decision

Pia is part of Drey's core, and so is the workspace memory. A plugin adds a
capability to her and never provides her (option C in each table).

The work is the price. A view alone would show memories that nobody uses, and two
of her would drift apart.

**The border**

1. One question decides where a piece belongs: would Pia need it if no crew
   existed? Her identity, the owner's instructions, her memory, focus, journal,
   conversations, skills, general tools and settings are core.
2. A *capability* is what a plugin registers with her: tools, the context they
   need, facts for her journal, kinds of card and kinds of topic. It ends with
   the plugin. Its text comes after who she is and what she knows of the owner,
   and replaces neither. Without the plugin she loses this and nothing else.
3. Crew manages the crew and shows it. It holds no file of hers. Chats about a
   ticket stay with the tickets.
4. She runs in Drey only. With Drey closed there is no turn of hers, as before.

**Her memory**

5. It is one for all workspaces and is handed to no agent. It lies with her
   instructions as plain files in `.drey/pia/` in the folder where the owner
   creates new workspaces, beside his personal prompts
   ([ADR-0131](0131-default-prompts-with-a-personal-and-a-workspace-layer.md)).
   What belongs to one computer, such as the open card, lies in the application's
   data folder.
6. A line that rests on the owner's own words in the conversation is kept at
   once. Code checks that the words stand in a message of his. Any other line is
   a proposal that he keeps or drops. A conversation that has read a *Private*
   folder keeps nothing.
7. What was kept is shown from the result of the tool, with a way to undo it.
   What the model says about it does not count. He sees every line with its
   source, edits it and deletes it.

**The workspace memory**

8. The files stay in `.drey/memory/` in the main folder, and an entry counts at
   once, as before. The core owns the format, the index, the counts, the archive
   and the commits. Everybody else, Crew included, uses its contract and never
   touches the files.
9. The same code runs in Drey and in the shell of Drey Service, which hands it to
   each part
   ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)). A change
   takes one lock for each memory across processes, reads the files again under it
   and writes nothing if the lock is not free in time.
10. A caller says who reads, not what may be read. The core decides by the marks
    of the main folder.
11. The core says when the memory needs tidying, checks the plan and applies it.
    Crew supplies an agent that makes the plan. Without Crew the rules that need
    no model still run, and the owner can ask for the rest.

**What this changes in earlier records**

- It continues [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md). Pia
  still runs in Drey's main process on a small core. No longer valid are: her
  files in Crew's folder, Crew's part as the keeper of her general chats and the
  one who answers her note, memory and web tools, no separate Pia without Crew,
  and the card for every line.
- It continues Crew's decision 0127. One memory for each workspace, counting at
  once, stays. No longer valid are: that the memory belongs to Crew, that there is
  none without it, and the confirmation of every line about the owner in its
  sixth rule.
- If it is accepted, Crew's repository gets the counterpart that says how Crew
  uses the contract.

## Consequences

- Pia remembers with Crew off, and on each connection that takes tools.
- The owner has one page to shape her.
- His files move once. The old ones stay, so there is a way back, but what is
  added later has to be copied back by hand.
- A line that he pasted from elsewhere counts as his words. The row and the list
  are the guard.
- Two processes depend on one lock. A folder that is synchronised between two
  computers is not protected by it.
- The plugin SDK has more to keep stable: the capability and the memory contract.
- Drey carries code that only an owner with agents uses fully, such as the check
  of a tidying plan.
- The older records keep sentences that no longer hold, because a decided record
  is not changed. This record names them.
