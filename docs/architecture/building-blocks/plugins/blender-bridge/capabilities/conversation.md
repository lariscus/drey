# Pia in a scene

You write "make the lamp warmer and show me", in any chat. How does the model get to see the scene, who asks you before something changes, and what keeps private things out of the wrong model?

## The idea

Blender is an **ability** of Pia: a set of tools that the plugin registers once, and that the chat runs like the others. So one chat can look up a sofa on the web, put it into the room and write it into the shopping list.

Two things are special about it:

- **She sees what she did.** A tool that makes a picture hands it back with its text. The chat shows it to the model in the next step and to you under the step.
- **You are asked in the middle.** What an ability changes usually waits on a card, and the answer ends there. Work in a scene goes back and forth: change, look, correct, look. So the plugin asks by itself while the tool waits, and she goes on after your click.

## Who takes part

```mermaid
flowchart TB
    CH["Chat with Pia<br/>the Assistant"] -->|"a call"| AR["Abilities (core)<br/>card? closed? marks"]
    AR --> BA["BlenderAbility<br/>may this model see the scene?"]
    BA --> PC["ProjectContext<br/>project and files"]
    BA --> TR["ToolRunner<br/>asks and runs"]
    TR --> BS["BlenderService"]
    TR -->|"newest picture"| IM["ImageStore<br/>for the panel"]
    BA -->|"text, picture, files"| AR
```

*The chat leads the conversation. The plugin only answers calls.*

| Component | Decides | Does not decide |
|---|---|---|
| Abilities of the core | whether a call runs, waits on a card or is closed, and whether the model gets the answer | what happens in Blender |
| `BlenderAbility` | whether this model may see the open scene, and what an answer holds | which folder is private |
| `ToolRunner` | when you are asked, and what runs | who may see the result |
| `ImageStore` | which picture is the newest in the panel | what the model gets |

## The flow

```mermaid
sequenceDiagram
    actor Y as You
    participant M as Model
    participant A as BlenderAbility
    participant T as ToolRunner
    participant B as Blender
    Y->>M: make the lamp warmer and show me
    M->>M: guide_read blender
    M->>A: blender_execute, with code
    A->>B: does it hold something private?
    A->>T: run it for this chat
    T->>Y: Run this code?
    Y-->>T: Allow once
    T->>B: run it there
    A-->>M: what it printed
    M->>A: blender_look
    A-->>M: text and picture
    M-->>Y: "The light is warmer now ..."
```

1. **The tools come with the guide.** Every message holds one line: there is a guide *blender*, and for which task. Only when the model reads it do the tools and the rules for working in Blender come into the chat. They stay for this chat.
2. **Is there a Blender?** If none answers, the call says so in one sentence, and the guide tells her to pass it on and not to try again by herself.
3. **May this model see the scene?** This is asked before the call and again after it, because you may bring something private into the scene meanwhile (see below).
4. **You are asked where the rule says so** ([Running Python](running-code.md)).
5. **The answer names what it holds:** the project file, the open `.blend`, a render, text from others. The core judges these files for the reader of the chat and marks the chat.
6. **The project's rules and notes** come with `blender_scene_info`, not with every message.

### A chat that belongs to a scene

The speech bubble of the panel opens a chat with the open scene as its thing. It stands as a mark above the message field and goes along with the message; `tell` says what is in the scene now. The thing is named by file and scene (`sceneId`). If another scene is open, she is told so. The newest chat of the scene is opened again.

### A choice between variants

She makes one after the other, renders each from the same camera, and asks with a question whose answers carry the renders ([tools of the Assistant](../../assistant/capabilities/tools.md#the-assistants-own-tools)).

### From outside Drey

A message from a page outside Drey can look at the scene. Whatever changes it waits on a card for you, because nobody would see a dialog there. The project's notes stay on your computer.

## Private folders

The rules are those of the core ([private folders](../../../../capabilities/private-folders.md)): a chat that has read something private is **bound**. Blender makes this harder, because it is a second memory. Import a private model today, start a new chat tomorrow and ask for a picture: there it is.

So a scene counts as private in two cases:

- **Something private was brought in.** The program that brings in a private script or model, or code of a bound chat, first sets a mark in the running Blender. The mark says only yes or no, ends with this Blender and outlives Drey.
- **Its open file is private.** The `.blend` is judged like every file, in each folder of yours it lies in, however it was opened. A file that was never saved, or lies in no folder of yours, is open.

| Situation | What happens |
|---|---|
| The scene is private and the model may not read private | nothing runs, and it gets neither text nor picture. The answer says how you can go on |
| The scene is private and the model may | the chat is bound |
| A private script, model or project file is read | the chat is bound |
| A bound chat wants to save a render outside a Private folder | you see the place and are asked first; what counts is where the file really comes to lie (`renderAsks`) |
| It wants to run code | you are asked every time |
| The project file is closed to this model | she works without it and is told so; only the address is still taken from it |

A file you send to Blender from the Files panel is judged for the connection of the settings at this moment.

## What is written where

| What | Where |
|---|---|
| The conversation, with the text of each call | the chat's note, as for every chat |
| A render | the vault. The chat names it and shows it again after a restart |
| A picture of the viewport | memory. The chat keeps which one it was; after a restart, or after 24 newer pictures, its place says that it is gone |
| The mark for private content | the running Blender |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Judge the scene before and after each call.** | You can bring something private in while it runs. | `blender-ability.spec.ts` |
| **Every tool that changes something asks by itself** (`asksItself`), so `ToolRunner` must do it. | It gets no card in a chat. | `blender-ability.spec.ts`, `tool-runner.spec.ts` |
| **An answer names its files and marks, also when it failed.** | The core can only judge what it knows. | `blender-ability.spec.ts` |
| **Set the mark in Blender before the content goes in.** | If it failed halfway, private content would be there without a mark. | `python.process.spec.ts` |

## Where a change goes

- **What she is told about working in Blender:** `BLENDER_GUIDE`.
- **Another fact from the project file for her:** `projectText`.
- **A tool that brings content from a file into Blender:** it judges the file, calls `readPrivate` of its caller if the file is private, and sets the mark in Blender first.

## Architecture decisions

- [A plugin's tool can show a picture and ask inside the answer](../../../../../09_architecture_decisions/0228-a-plugin-brings-pictures-into-the-chat-and-asks-inside-the-answer.md)
- [Pia gets abilities](../../../../../09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)
- [Private belongs to the connection](../../../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
- [One place decides what is read](../../../../../09_architecture_decisions/0141-one-read-point.md)
