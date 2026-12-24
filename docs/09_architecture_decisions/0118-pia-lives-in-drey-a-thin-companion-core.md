# 0118. Pia lives in Drey's main process, on a thin companion core that modules attach to

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-25 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

At the time of the decision Drey had two conversation partners, each with a loop
of its own. A loop asks the model, runs the tools it asks for and asks again.
The loop of the Assistant, which answers on notes, ran in Drey's main process
([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)). The loop of Pia ran
in the tickets engine of Crew. Crew is the part of Drey where agents work on
tickets, and its engine ran in Drey Service, a background process
([ADR-0092](0092-drey-service-the-shipped-background-process.md)).

The owner wanted one companion who remembers them, plans with one model in a
bounded context and takes a ticket from concept to code.

Drey Service existed only when tickets were set up, and the tickets side was
planned to move into a repository of its own. A companion built on the loop in
the engine would be tied to that side. One built inside the Assistant would be
shaped around notes only.

A review of the design found it too much of one piece, because every feature
leaned on every other.

## Decision drivers

**Weighed.** No order of importance was recorded.

- One companion with one memory.
- Not tied to the side that moves into its own repository.
- No extra process boundary and no second host to keep equal.
- Pia is there while Drey is closed, also on the phone.
- Little has to move.

## Options considered

Where Pia's loop runs. A *host* is a program that runs the loop. 5 meets the
driver fully, 1 hardly. The scores were added later from the recorded arguments.

| Driver \ Option | A | **In Drey Service:** one loop there, with a connection into the desktop for notes | B | **A package with two hosts:** Drey and Drey Service | C | **Keep two loops:** the Assistant and Pia stay apart | D | **In Drey:** a package with one host, Drey's main process |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| One memory | **★ 5** | One loop | **★ 5** | One shared package | 1 | Two partners who share no memory | **★ 5** | One loop |
| Not tied to tickets | 1 | Bound to the side that leaves | 4 | A package of its own, but chats about tickets and the day run in the service | – | not recorded | **★ 5** | The package belongs to Drey |
| No boundary, no second host | 1 | Every note action crosses processes, the riskiest piece | 1 | Two hosts to keep equal, with no demand yet | – | not recorded | **★ 5** | Pia and the editor share a process |
| There with Drey closed | **★ 5** | Stays available | **★ 5** | The phone keeps a conversation | – | not recorded | 1 | Nothing runs her |
| Little to move | – | not recorded | – | not recorded | **★ 5** | No migration | – | not recorded |
| **Total** | 12 | | 15 | | 6 | | **★ 16** | |

Some scores of B and C are missing. The totals cover only what was recorded, so
they do not settle the order between B and D.

For the cut into a small core and modules, no other option was recorded.

## Decision

Pia runs in Drey's main process (option D), on a small core of four parts that
modules attach to and never change.

*Not tied to tickets* and *No boundary* decided. A keeps Pia there with Drey
closed, and that was given up: the agents can work while Pia sleeps, and she
catches up at the next start. B would have kept her on the phone, but with two
hosts for one person. The owner preferred her in one place. The concept had to
work first, and the phone came after it. The core is cut thin so that each part
sits behind a small interface, and everything else can be switched off and
measured on its own.

**The core** has four parts. The memory store and the consent gate are a package
of their own, with Drey as its one host. The loop and the assembler are shared
code, which the package passes on to modules.

1. **Tool loop.** The loop of
   [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md). It reaches a model
   through a small interface that the caller fills in. Where a command-line
   agent program answers Pia, that program runs the loop instead
   (Crew's decision 0128).
2. **Context assembler.** One function without side effects builds the request
   from layers, within the size the model can take. It also returns the *turn
   manifest*, a list of what went in. Who Pia is and what she knows come first,
   then the conversation, then what belongs to this turn only, so that the
   provider can reuse the unchanged start. When the request is too big, the
   oldest turns are left out first, then the layers marked as optional, never
   who she is and never the owner's words.
3. **Memory store.** It holds the owner's current focus, the lines Pia remembers
   with their source, date and last use, facts for her journal, and one card
   with proposed lines. A line she proposes reaches her memory file only after
   the owner keeps it. The memory of the workspace is something else. What she
   stores there asks nobody (Crew's decision 0127).
4. **Consent gate.** A proposal becomes a card, and only what the owner
   confirmed runs, once. Modules add their kinds of card to it. Today it holds
   the memory card. Pia's cards for the board are carried out in Drey Service,
   behind the gate of Crew's decision 0108, which also names
   what starts without a card.

The package uses no Electron, no Node module, no plugin, no tickets engine and
no code of Drey's main process or window. A lint rule checks the imports. The
loop and the assembler lie outside the package because the Assistant and the
code of the tickets engine use them too.

A **module** adds tools to the loop, layers to the assembler or kinds to the
gate. It uses the four parts and nothing else, and it can be switched off and
measured on its own. No module is built yet.

**Who does what**

- Drey Service is Drey's background process, and a plugin adds its part to it
  ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)). Crew's
  part keeps Pia's chats ([ADR-0111](0111-one-chat-per-person-and-topic.md)),
  collects what she should know of the board, answers her ticket, note, memory
  and web tools, and carries out cards. It calls no model for her.
- Each of her turns is handed to Drey, which builds the request, calls the model
  and sends back the answer. The turn is handed over, not the request of whoever
  asked, so the desk, the phone and Mission Control (Crew's page for the
  browser) reach the same Pia. Moving the whole chat service into Drey, or the
  round that reads the cards, was turned down. Stop works from each of them, and
  there is no time limit
  ([ADR-0014](0014-no-chat-timeout-cancellable-tasks.md)).
- The agents need no Pia. With Drey closed, a message to her gets one sentence
  that says she needs Drey.
- When Drey starts, Pia catches up on what happened on the board and writes it
  into her journal in the daily note, unless that note is closed to her or has
  unsaved changes. Then it waits. While Drey runs, she takes new events as they
  come. Drey builds these sentences from fields such as a ticket's title and
  does not copy an agent's report or a web page into them. A title written by an
  agent can still appear.
- Her memory files and her state file (the open card, journal facts and how far
  she has caught up) lie in her profile folder in Crew's own folder. Drey reads
  and writes them through Drey Service, so that folder keeps one writer. Her
  memory and focus files are committed to Git, the state file never. Writing the
  state file from Drey directly was turned down as a second writer. Committing
  it was turned down too: a commit for every change, and another computer would
  write the same journal facts again.
- Until Crew is set up there is no separate Pia to pick. The Assistant answers
  with a short built-in identity and no memory. A request for tickets gets one
  fixed sentence that says what to do. With Crew, a chat about a note carries
  what Pia knows, except on a concept.

**What she reads**

- Her tools never open secret files, such as keys and `.env` files, or binary
  files. A link is judged by where it leads.
- What her tools may read of the owner's folders follows the access marks
  ([ADR-0130](0130-the-gate-of-pias-access.md),
  [ADR-0138](0138-private-is-a-connection-flag.md),
  [ADR-0141](0141-one-read-point.md)). Tickets, her own memory and the memory of
  the workspace are not judged by them. If Copilot CLI answers for her, it is
  not proven that its own tools stay off, and they would not ask the marks
  (Crew's decision 0128).
- For a message from the phone or from Mission Control she looks up no code and
  no notes, with one exception: her own journal entries in the daily notes, also
  in a *Private* folder if the connection is trusted. Tickets, the profiles of
  the agents, the memory of the workspace and, if allowed, the web stay open to
  her.
- Text from the web and from repositories is marked in the request as untrusted.

**The turn manifest** records each turn: the layers with their size, what was
left out, the tools offered and called, the model, the use the provider reported
and the cost. It stays on the computer and is never committed. It is meant for a
view of a turn, for replaying tests and for tracing faults. Replaying tests from
it is not built yet.

The assembler was put beside the loop instead of into the new package at once.
The engine could already reach it there, and it needs no move later.

## Consequences

- Pia and the Assistant share the loop, the assembler and her memory.
- Pia is spread over two processes. Drey Service needs an open connection from
  Drey for every turn of hers.
- With Drey closed there is no Pia, also not on the phone or in Mission Control.
- Her state is per computer. A second computer starts with no open card and
  catches up on its own. Her memory goes wherever Git takes Crew's folder.
- Each new layer takes room from the model's context and must fit the budget.
