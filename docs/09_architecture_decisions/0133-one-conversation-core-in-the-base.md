# 0133. Drey's core owns every conversation, and plugins plug into it

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey had two kinds of conversation: the chats of the Assistant plugin and the
chats with Pia, the companion of the ticket plugin. They went two ways. The
Assistant owned its chats whole. Pia's chats were kept by the ticket engine and
only drawn by the Assistant, through a conversation target: an interface by
which a plugin implements a whole conversation itself. So every chat feature was
built twice or as a special case.

The owner also plans to move tickets into a repository of its own. That works
cleanly only if tickets reach conversations through versioned interfaces of the
plugin SDK, not through the inside of the Assistant.

The core already owned the connection to the model and the tool loop
([ADR-0047](0047-llm-provider-abstraction.md),
[ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)) and the transcript
([ADR-0110](0110-the-chat-transcript-is-a-base-component.md)).

## Decision drivers

**Weighed.** No order of importance was recorded.

- A conversation feature is built once.
- The contract does not depend on a plugin that can be switched off.
- Pia's chats stay readable on the phone and in the history of the tickets
  vault.
- Dictation sends no audio away unasked.

## Options considered

**Who owns a conversation**

| Driver \ Option | A | **The core** | B | **A stronger Assistant plugin** that other plugins depend on | C | **More on the conversation target:** add title, Stop and cost to it |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: one place for every feature | – | Not chosen: the SDK has no dependencies between plugins, and the behaviour would sit in a plugin that can be switched off | – | Not chosen: every next feature would still be built twice |

**Where Pia's chats are kept**

| Driver \ Option | A | **A store of her own** in the tickets vault | B | **Chat notes**, like the Assistant's |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: they stay on the phone and in the history of that vault | – | Not chosen: they would lose both |

**Dictation on the desktop**

| Driver \ Option | A | **The operating system** (Windows voice typing) | B | **The browser's speech recognition** | C | **A speech model on the computer** (Whisper) |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: already there | – | Not chosen: it fails inside Electron and would send audio to Google unasked | – | Not chosen: excluded before, for the time being |

## Decision

Drey's core owns every conversation. A plugin says who answers and adds to the
conversation through interfaces of the SDK.

This was preferred because each feature then exists once, and tickets can leave
the repository without depending on the Assistant.

What follows for everybody who builds on it:

**The core**

- It owns the model of a conversation and its turns (a turn is one message and
  its answer). It runs the turns, with Stop and titles. A chat has one turn at
  a time. Today the input area and the responder see to that, not the core. The
  cost of every turn counts against the month budget: a responder reports its
  turns, the core reports the titles.
- It owns the store interface and the store for chat notes
  ([ADR-0048](0048-chats-as-vault-notes.md)).
- It owns the input area with drafts, attachments, dictation, the context chips
  (switches such as *Web*), Stop and the model menu, and also the conversation
  panel, the chat list and the transcript. Besides the panel, a conversation is
  to have a place in a tab and in a column beside the text; that is not built
  yet.

**Plugins**

- They plug in as responders (who answers a turn), tool groups, menu actions
  and chips of the input area, commands that start with `/`, and providers of
  context. Stores (where a responder's chats are kept) are to follow the same
  way; the SDK cannot register one yet.
- A turn runs where its responder lives, in the main process or in the window.
  The responder gets a signal by which Stop cancels it.
- A plugin does not write into another plugin's existing chat unless the
  responder names it as a guest.
- Only the plugin of the default responder gets the store for chat notes.
- The core decides what of the vault may go with a turn
  ([ADR-0141](0141-one-read-point.md)).

**Who is what**

- The Assistant plugin is the default responder, with its prompts, suggestions,
  review and its own tools. The model searches the vaults with its tools
  ([ADR-0143](0143-the-model-searches-the-vault-itself.md)).
- Tickets is to use only these interfaces, with Pia as a responder and a store
  of her own in the tickets vault. This is not built yet: Pia still runs as a
  conversation target. Her consent rules stay hers
  (Crew's decision 0108). The core draws her cards and passes
  the clicks back.
- The older conversation target is to be marked as deprecated. An adapter
  carries it until a new major version of the SDK removes it.

**Dictation**

- On the desktop the microphone button starts Windows voice typing and is hidden
  on other systems. A Windows privacy setting decides whether speech is
  recognised on the computer or online. Mission Control on the phone keeps the
  browser's speech recognition.

## Consequences

- A new conversation feature is built in one place, and every partner can have
  it.
- The SDK is much larger and has to stay compatible.
- Pia and Blender are still conversation targets, and the Assistant registers
  one too. Until that ends, the core carries two ways to run a turn.
- Changing the input area or the panel now means changing the core.
