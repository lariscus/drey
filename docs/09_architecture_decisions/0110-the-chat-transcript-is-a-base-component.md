# 0110. The chat transcript is a component of the core that knows only generic entries

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-18 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A transcript is the list of messages and steps of a conversation on screen.
Drey drew two of them in two ways: the ticket plugin had its own for the run of
an AI worker, and the Assistant plugin had another for its chats.

The goal was one chat look across Drey, for the Assistant, Mission Control (the
web page for phone and tablet), a chat with one worker persona and a live run.
A plugin may not import another plugin's code, and its window part reaches the
core only through shared code and the plugin SDK
([ADR-0044](0044-runtime-plugin-system.md)).

## Decision drivers

**Must**

- Every conversation can use the component, and it is not tied to tickets.

**Weighed**

- Code that needs the page (HTML, CSS, the code highlighter) is not placed where
  every plugin bundle and the main process see it.

## Options considered

| Driver \ Option | A | **A shared module:** code in the folder that the window and the main process both use | B | **A component of the core:** code in the window part of the core, reached through the SDK |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: it puts page code where every bundle and the main process see it | – | Chosen: every plugin reaches it, and page code stays in the window |

**Ruled out:** a component inside the ticket plugin. The Assistant could never
use it.

## Decision

The transcript is a component of the core. It draws a list of generic entries,
and plugins reach it only through the SDK.

This is the place that every conversation in Drey's window can reach without
bringing page code into the main process.

What follows for everybody who builds on it:

- The component draws plain HTML without Angular, because plugins mount plain
  HTML.
- It knows user messages, answers, thinking, tool steps, folds, cards, notices,
  errors and the like. No entry names a ticket, a run, a persona or a chat note.
- A plugin creates one with `ui.createTranscript`. The core's conversation panel
  ([ADR-0133](0133-one-conversation-core-in-the-base.md)) draws every
  conversation with it.
- The caller hands over the whole list each time. The component compares it with
  what it drew and keeps every unchanged entry, so a fold the reader opened
  stays open while an answer streams. Each entry needs a stable key.
- It follows new output only while the reader is at the bottom. Otherwise it
  offers a button to jump there.
- A block that only its plugin can draw is a custom entry or the body of a card.
- A plugin may bring its own Markdown renderer, or turn parts of plain text into
  links.
- It offers a reading look for chats and a dense look for runs.
- A new kind of entry is added in a new minor version of the SDK. The meaning of
  an existing kind does not change within a major version.

## Consequences

- One look and one code path for every conversation that uses it. A new surface
  adds entries, not another transcript.
- The SDK is larger, and it has to stay compatible.
- The component cannot compare functions. A custom entry is drawn again only
  when its version changes, and a card only when its data changes.
- Mission Control does not use the component. It draws its chat itself.
