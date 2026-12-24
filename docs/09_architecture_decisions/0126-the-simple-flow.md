# 0126. A ticket is one session with one profile, planned as a graph and accepted on one card

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-03 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey is a notes application. Its plugin Crew lets AI agents build what a note or
a sentence asks for, as *tickets* (pieces of work) in a code repository. The
owner ran real agents and found the way from idea to result scattered, without a
clear idea behind it and far too complicated. A review had found the parts
mostly sound, but nothing carried the whole. He had to know about two dozen
notions, there were six ways to start building under three names, and about
twelve actions led from an empty app to a finished result.

His aim: write a concept anywhere, talk about it, have it reviewed, say "build
it", accept one proposed plan, let the agents work in parallel, and accept the
result. One assistant to talk to is enough.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner can operate the whole without knowing its machinery.
- He has few actions to take.
- Much runs in parallel, and he can take it in and decide quickly.

## Options considered

The alternative to the whole was to repair single parts of the existing way of
working. The owner judged that this would not make the whole hang together. For
single points he also turned down a board of columns beside the list, and a
build that leaves the model's open changes out of the note.

## Decision

There is one way from a concept to merged work: an analysis plans tickets as a
graph, the owner accepts them on one card, and each ticket is one session of one
agent with one profile.

1. **One voice.** Pia, the assistant, is the one he talks to. The chat never
   switches by itself; the open note goes along as context. A concept (a note
   marked `kind: concept`) has chats of its own. There Pia answers as *the
   architect*, a role with its own instructions. This works without Crew.
2. **Review.** A button on a concept starts fresh passes by review profiles he
   picks. A pass knows nothing of the conversation. Its findings are tracked
   changes ([ADR-0124](0124-pia-s-changes-are-tracked-changes.md)). The
   profiles offered are the assistant's own views of a concept. Offering Crew's
   review profiles and using another model of the same class is not built yet.
3. **Build.** *Build* on a concept, "build it" in a chat, or an order in plain
   words starts an analysis at once, as a visible job that only reads
   (Crew's decision 0123). An outside
   program can ask for the same. A concept is built as it stands: unsaved edits
   are saved, the model's open changes are accepted into it (the note must be
   open for that), open comments are ignored. An order in words goes the same
   whole way as a concept.
4. **The graph.** The analysis cuts tickets small enough for one session: about
   45 minutes (a warning from 90), at most one new interface and eight places
   in the code, all set in a file. Each ticket says what it does, what it needs
   from which ticket and provides to others, how it is checked, and which
   profile and class of model it takes. Code, not a model, checks that the
   graph holds and that there is a test for the whole. A faulty plan goes back
   to the analysis. No ticket has a planning step of its own.
5. **One card.** The owner reads the plan on one card. He can comment, remove,
   accept one ticket with those it needs, or accept all. Pia answers a comment
   and changes the plan or not. He overrules her with one sentence naming the
   risk, which the agent and the final report get. The card stays as the status
   of the order (the parent ticket of the plan).
6. **One ticket, one session**, in its own copy of the repository (a Git
   worktree). Its checks must pass; a failure goes back to the same agent, and
   after the third the ticket waits for the owner. A passed ticket is merged
   into the order's branch (Crew's decision 0107). A
   merge conflict gets one repair by an agent, then goes to the owner. A ticket
   that turns out too big while it is built is cut again, and needs a new
   accept only if its scope or interfaces change. This is not built yet.
7. **Profiles.** A profile is a set of skills, instructions and one line saying
   what it is suited for, named after its purpose. The analysis picks from
   these lines. Reviews, the test of the whole and question jobs have profiles
   too. A profile may set a lowest or a fixed model
   (Crew's decision 0095). A question too big for
   Pia to answer herself becomes a job that changes nothing in the project and
   reports into her chat. It may build and test in a copy of its own.
8. **The queue.** Nothing starts from the Inbox. A ticket that builds something
   enters the queue only through the owner, a card of Pia that he confirms, or
   an accepted order. Jobs that change nothing in the project start without a
   card: the analysis, a question job and the clean-up of the workspace memory.
   So does the repair of a merge conflict in an accepted order. Only a running
   session takes a place (Crew's decision 0142);
   the number of sessions at once, in all and per account
   (Crew's decision 0095), is the only limit on
   how much runs, and a parent ticket takes no place. A free place goes first
   to a session whose question was answered, then to urgent tickets, then to
   work that completes an order, then to tickets of orders already started,
   then to new ones. One switch, the *Autopilot*, stops or lets agents start by
   themselves. It does not start a ticket whose next step is Pia's: the owner
   starts that one. It is on for a new tickets folder and survives restarts. If
   its stored state is missing or cannot be read, it is off.
9. **The end.** The finished order runs its test of the whole and the chosen
   reviews, and comes to the owner with one report. *Accept* merges it into the
   repository (Crew's decision 0136). His comments on
   the report become further tickets of the same order.
10. **What he watches.** A list grouped by state, with tickets under their
    orders, and the order's card, which shows how far each ticket is. All
    talking happens in the chat panel: the chat of a ticket shows what its
    agent does, and what he types reaches it. There is no board of columns.
11. **No migration.** These rules hold for new tickets. Old tickets, chains and
    profiles are not converted.

## Consequences

- The owner needs three actions from a concept to accepted work: *Build*,
  *Accept all*, *Accept*.
- Named personas, chains of several agents per ticket and the board of columns
  are gone from the screens. The code still uses the words *persona* and
  *chain*.
- Without a review after each ticket, a broken interface may show only at the
  test of the whole. The check of interfaces in the plan makes this acceptable.
- A failed test of the whole or a review does not stop the order; it stands in
  the report. Today only an agent run with Claude Code can run that test. With
  Kimi or opencode the report rests on reading the code, and Copilot cannot
  take this job.
- On the phone and in Mission Control, the web page for Crew, the owner can
  change or remove tickets on the card and accept all. He cannot comment there
  or accept a single ticket.

**Look at it again** after the first real order: it decides whether a review
after each ticket that defines an interface becomes the normal case.
