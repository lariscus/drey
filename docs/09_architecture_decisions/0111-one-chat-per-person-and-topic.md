# 0111. Pia's chats are kept in one folder per person and topic, with a ticket or "general" as the topic

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-19 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey's companion for the crew of AI agents is called Pia. Her chats are Markdown
files in the tickets folder. A *topic* is what a chat is about: one ticket, or
nothing in particular ("general").

All chat files lay in one folder, and what each one was could only be read from
its header. Chats of Pia mixed several tickets. The owner wanted each chat to
keep one subject, so that it stays short and its beginning stays the same from
turn to turn, which a model can reuse from its cache. The existing files had to
keep every word. They were moved once, unchanged.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A chat has one subject and stays short.
- Where a chat belongs is clear from its place.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments. A dash means that nothing was recorded.

| Driver \ Option | A | **Folders:** one per person and topic | B | **Header keys:** all files stay together and name both | C | **One thread per ticket,** shared by all |
|---|:-:|---|:-:|---|:-:|---|
| Short, one subject | **★ 5** | Each person's chat on a ticket is its own | – | not recorded | 1 | Refused: a shared thread grows long |
| Clear from the place | **★ 5** | The path names person and topic | – | not recorded | – | not recorded |
| **Total** | **★ 10** | | 0 | | 1 | |

## Decision

A chat lies in `tickets/_meta/chat/<person>/<topic>/`, chosen over keys in the
file header. The topic is a ticket or "general". The folder can hold several chat
files. The newest is the current one, and a new chat adds a file.

- Every new chat in these folders is Pia's. She has the chats about each
  ticket, and the general chats of each day.
- Opening a work, a ticket or the day, shows its newest chat.
- News about the whole board appears in Pia's general chat, not in the chat of
  a ticket.
- The chat does not switch by itself when another tab is opened
  ([ADR-0126](0126-the-simple-flow.md)).
- A topic that is neither a ticket nor "general" is not used. The chat then
  goes to the ticket its title names, else to "general". So a program cannot
  choose a path.
- Chats of other persons from earlier stay where they are and open as text that
  can only be read.
- Chats about notes are kept as notes
  ([ADR-0048](0048-chats-as-vault-notes.md)).

## Consequences

- The talk about a ticket is found in one place, on the desk and on the phone.
- Each topic collects several files over time.
- A file that lies directly in the chat folder is not read.
