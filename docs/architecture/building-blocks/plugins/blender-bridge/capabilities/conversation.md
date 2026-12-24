# Talking about a scene

You write "make the lamp warmer and show me". How does the model get to see the scene, and what keeps private things out of the wrong model?

## The idea

A model works in turns: it gets text, and it can ask for a tool. The answer of a tool is text again. A picture does not fit into it. Models take pictures only together with a message from the user.

So the plugin uses a small detour. When the model asks for a look at the scene, the tool puts the picture aside and answers "The picture is attached to the next message". When the model has finished, the plugin itself writes the next message in your place: "The viewport picture is attached. Describe what you see and continue." This message carries the picture.

For you it is one answer. For the model it was two messages:

| Message | From | Content |
|---|---|---|
| 1 | you | Make the lamp warmer and show me. |
| | Assistant | sets the switch `lamp_warm`, asks for a look |
| 2 | the plugin | (picture) Describe what you see and continue. |
| | Assistant | "The light is warmer now, and the corner behind the sofa is a little dark." |

## Who takes part

```mermaid
flowchart TB
    AS["Assistant panel<br/>draws the conversation"] --> TH["PiaTurnHost<br/>leads the turn"]
    TH --> CP["Who answers<br/>the Assistant, or Crew's Pia"]
    TH --> CH["Model connection (core)"]
    CH -->|"tool calls"| TH
    TH --> TR["ToolRunner"]
    TR --> IM["ImageStore<br/>the newest picture"]
    IM --> TH
    TH --> BI["ThreadBinding<br/>has it read Private?"]
```

*The plugin leads the conversation. The Assistant only shows it.*

| Component | Decides | Does not decide |
|---|---|---|
| `PiaTurnHost` | what the model gets, when a turn goes on, when it is refused | how Blender is reached |
| `PiaThread` | what belongs to this one conversation | |
| `ImageStore` | which picture is the newest, and which one waits for the model | who may see it |
| `ThreadBinding` | whether this conversation is bound to trusted connections | which folder is private |
| Companion, only with Crew | Pia's character and memory; without her the Assistant's own short identity stands there | |

In the window, `registerTarget` hands the conversation to the Assistant panel, and `mountPinned` draws the strip with the picture above it.

## The flow

### A turn with a picture

```mermaid
sequenceDiagram
    actor Y as You
    participant H as PiaTurnHost
    participant M as Model
    participant T as ToolRunner
    participant I as ImageStore
    Y->>H: make the lamp warmer and show me
    H->>H: may this connection see this scene?
    H->>M: who you are, the project, the conversation, your words
    M->>T: blender_set_prop
    T-->>M: lamp_warm is now true
    M->>T: blender_look
    T->>I: keep the picture
    T-->>M: attached to the next message
    M-->>H: "Changed. I am looking at it."
    H->>I: does a picture wait?
    H->>M: the picture: describe and continue
    M-->>H: "The light is warmer now ..."
    H-->>Y: the answer
```

*At most three times in a row a picture leads to a further message. After that the turn ends.*

### You start a new conversation in the middle

```mermaid
sequenceDiagram
    actor Y as You
    participant H as PiaTurnHost
    participant M as Model
    participant T as ToolRunner
    M->>T: blender_look
    Y->>H: New thread
    H->>H: a new conversation, no picture
    H->>M: stop
    T-->>H: here is the picture
    H->>H: its conversation is over, drop it
```

*A turn holds on to the conversation it began in. What it still brings never appears in the new one.*

### Step by step

1. **A message is taken, or refused.** While a turn runs, a second message is refused with a text. So is a message for a conversation that is no longer open.
2. **Can the model use tools?** If not, a notice says so, and no model is called.
3. **Blender is asked whether it holds something private,** and the connection is checked (see below).
4. **What the model gets is put together:** who answers (`SEED_IDENTITY`, or Pia's layers with Crew), the rules for working in Blender (`BLENDER_RULES`), the project file (`blenderLayerText`), the conversation so far, your words. The whole conversation is sent each time. If it becomes too long, the core shortens it as in other conversations.
5. **The model works.** It has the tools for Blender and those for notes of the active vault, with Crew also Pia's own and the one that hands over a ticket. Before each tool that reaches Blender, Blender is asked again whether it holds something private. If it does not answer, the tool does not run.
6. **A new picture leads to another message.** If the model cannot read pictures, it works on without them, and a notice tells you.
7. **You can add a picture yourself** by dropping it on the conversation. It goes with your next message.
8. **A picture of the panel is only shown.** *Refresh image* and *Live image* take pictures for you, not for the model. They start no further message and do not take the place of the picture that waits. Only the last picture that a tool made or you dropped waits, and the strip above the conversation shows it.

A failure of the model or of the network appears as an entry in the conversation. You can go on writing.

## Private folders

The rules for Private are those of the core, explained in [private folders](../../../../capabilities/private-folders.md): a conversation that has read something from a Private folder is **bound**. From then on only a connection you marked as trusted may continue it. Blender makes this harder, because it is a second memory. Import a private model today, start a new conversation tomorrow and ask for a picture: there it is.

So the plugin also remembers it **in Blender itself**. The program that brings in a private script or model, or code of a bound conversation, first sets a mark in the running Blender. A private `.blend` that you open with *Open in Blender* sets none. The mark says only yes or no. It ends when this Blender ends, and it outlives Drey.

| Situation | What happens |
|---|---|
| The model reads a Private note, script, model or project file | the conversation is bound |
| Blender has the mark | every conversation is bound from its first message; a connection that is not trusted is refused, and the text says that restarting Blender ends this |
| A picture from such a Blender or such a conversation | it carries the mark too; a connection that is not trusted never gets it |
| A bound conversation wants to save a render outside a Private folder | you see the place and are asked first; what counts is where the file really comes to lie (`renderAsks`) |
| It wants to run code | you are asked every time |
| It wants to make a ticket, or a note in Pia's memory | refused; Crew and the memory are read by other connections as well |
| The project file is closed for this connection | the model works without it and says so; only the address is still taken from it |

The connection is looked at again right before each message to the model. If you switched to another one in the settings during a turn, the turn stops instead of sending what it has read.

If you send a file to Blender from the Files panel, it is judged for the connection that the settings hold at this moment. The model will see it in the scene.

Files are judged through `ProjectContext`, which asks the read point of the core. If the core cannot judge a file, it counts as closed. If it cannot be found out where a render would come to lie, you are asked.

## What is written where

| What | Where |
|---|---|
| The conversation | memory; *New thread* and the end of Drey drop it |
| The newest picture | memory; dropped with the conversation |
| A render | the vault |
| What each model call was made of and used, without the texts | the user data folder, for each vault, or under `no-vault` while none is open (`TurnManifestStore`) |
| The mark for private content | the running Blender |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A turn works on the conversation it began in, never on "the current one".** | The end of an old turn would appear in the new conversation, or bind it. | `pia-binding.spec.ts` |
| **Judge the connection right before each call.** | The settings can change during a turn. | `pia-binding.spec.ts` |
| **Set the mark in Blender before the content goes in.** | If it failed halfway, private content would be there without a mark. | `python.process.spec.ts` |
| **Ask Blender for the mark before each tool; no answer means no.** | The Blender behind the address can be another one by now. | `pia-binding.spec.ts` |
| **A picture carries its mark with it.** | It can outlive the Blender it came from. | `tool-runner.spec.ts`, `pia-binding.spec.ts` |
| **Only a picture meant for the model waits for it:** one from a tool or one you dropped (`put`). What the panel takes for itself is only shown (`show`). | With *Live image* on, each answer would lead to further messages, and your screenshot would be gone before you send it. | `bridge.spec.ts` |
| **Say it when a model cannot see pictures or cannot use tools.** | You would think that it had looked. | `main.spec.ts` |

## Where a change goes

- **What the model is told about working in Blender:** `BLENDER_RULES`.
- **Another fact from the project file for her:** `blenderLayerText`.
- **A tool that brings content from a file into Blender:** it judges the file, calls `readPrivate` of its caller if the file is private, and sets the mark in Blender first.
- **Keeping the conversation after a restart:** it is not enough to save the text. The binding must be saved with it, and judged again when it is read.

## Architecture decisions

- [Pia lives in Drey](../../../../../09_architecture_decisions/0118-pia-lives-in-drey-a-thin-companion-core.md)
- [Private belongs to the connection](../../../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
- [One place decides what is read](../../../../../09_architecture_decisions/0141-one-read-point.md)
