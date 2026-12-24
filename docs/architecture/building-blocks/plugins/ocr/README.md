# OCR

The OCR plugin has a model read the text of a picture in a vault and puts the text under the picture in a note, or into a new tab. (OCR stands for optical character recognition.) It is a block of its own because it is one feature that can be switched off: it sends picture files to a model, which no core block does on a menu click by itself.

This page opens the block *OCR* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the entry **Recognize text** in the menu of a picture, embedded in a note or open in its own tab,
- one run per click: checking the picture, sending it with a fixed instruction, showing progress and allowing a cancel,
- placing the answer, always through a view the owner sees.

**It is not responsible for**

- which connection and model answer: the [model connection](../../model-connection/README.md), with the choice from the settings,
- what is private or closed: the owner sets it, and the [read point](../../read-point/README.md) applies it,
- writing the note: the confirmation of the [Shell](../../shell/README.md) saves it,
- pictures from the web. They have no entry.

The plugin brings no recognition program of its own. A model that can see pictures does the reading, so **recognizing means sending the picture to a model**. A provider on the internet receives the page.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| A row in the context menu of a picture | Owner | Start a run |
| One method between its two parts, with a stream of partial text | Its own window part | Run one picture |

**Uses**

| Neighbour | What for |
|---|---|
| [Shell](../../shell/README.md) | Menu row, dialog, confirmation of a change, new unsaved tab |
| [Model connection](../../model-connection/README.md) | The chat call with the picture, what the connection can do, cancel |
| [Read point](../../read-point/README.md) | Verdict on the file where it really lies |
| [Vault layer](../../vault-layer/README.md) | The path of the file, the workspaces with their access lists |

## Building block view

![OCR consists of the menu entry and the progress and result part in the window, and of runOcr and ocrRefusal in the main process](parts.svg)

*The window part knows which picture was clicked and where the text goes; the main process part judges, reads and sends the file.*

### The menu entry

It decides which picture is meant. A click on the picture itself gives the vault and the path from the picture's address (`vaultImageFromUrl`). A click on its line in the text (`imageTargetFromLine`) reads the path beside the note first and then from the top of the vault. The row is gray if the AI features are off or the connection cannot take pictures, so the owner sees that the feature exists.

### Progress and result

This part of the window shows a dialog with the partial text, the seconds that have passed and **Cancel**. A click beside the dialog does not close it, because it is the only place that shows the run and can stop it. For a picture in a note it puts the text below the picture's line and asks before the core saves. The note may have changed since the click, so the line is followed through the change (`followLine`). If the picture or the note is gone, or the note was closed before the owner answered, the text opens in a new tab with a message, and is not lost. For a picture in its own tab there is no note, so it opens the text as a new unsaved one. The plugin itself writes no file.

### `runOcr`: one run

It checks that the AI features are on and the connection takes pictures, asks `ocrRefusal`, accepts only PNG, JPEG, WebP and GIF, reads the file and calls the model. It owns the fixed instruction (`OCR_SYSTEM`): write down exactly what is there, keep the structure, mark what cannot be read, add nothing. It removes one code block that wraps the whole answer. The answer may be as long as an answer in a chat, by the limit in the settings. If the model reached that limit, the owner is told that the text ends early. A change to what the model is asked, or to which kinds of picture go, belongs here.

### `ocrRefusal`: may this picture go?

It answers whether this picture may go to this connection, and returns a refusal that the owner can read. It asks three questions in order, described [below](#what-private-means-here). It owns no list and decides nothing about what is private.

## Runtime view

```mermaid
sequenceDiagram
    participant E as Menu entry
    participant P as Progress and result
    participant R as runOcr
    participant G as ocrRefusal
    participant RP as Read point
    participant M as Model connection
    E->>P: vault and path of the picture
    P->>R: run
    R->>G: may this connection get it?
    G->>RP: where does the file really lie?
    alt refused
        R-->>P: the reason, shown in the dialog
    else allowed
        R->>R: read the file
        R->>M: instruction and picture
        M-->>R: partial text
        R-->>P: partial text
        R-->>P: the whole text
        P->>P: find the picture's line again
        P->>P: confirmation, or a new tab
    end
```

The check stands before the picture is opened. The call has no time limit, because a model on the owner's computer may need minutes. **Cancel** ends it at any time, but the provider may have the picture by then. A cancelled run and an empty answer close the dialog without a word. A picture without text is offered as `[no text]`.

### What private means here

`ocrRefusal` asks, in this order:

- **Can the access lists be read?** If not, the answer is no. A broken list must not open a folder.
- **What do the lists say about the folder?** *Deny* closes it for every model. *Private* opens it only for a connection that the owner marked **May read private folders**. That a model runs on the owner's computer is not enough, and a model whose name marks it as a cloud model gets nothing private even with the mark.
- **Where does the file really lie?** A link in an open folder may lead to a picture in a closed one. The read point follows it and judges the real place. It also refuses a link that leads out of the vault, a file that holds keys and a file on the *Never read* list.

A vault that belongs to no workspace has no lists. The third question is asked anyway. What the marks mean in general is on [Private and closed folders](../../../capabilities/private-folders.md).

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The recognized text | The note, or the new unsaved tab | The owner's text |
| Partial text of a run | The dialog | Gone when the run ends |

The plugin keeps no settings, no list of recognized pictures and no copy. A second run on the same picture asks the model again.

### Rules

##### INV-OCR-01 No image reaches a model before the core's decision

A picture is read and sent only if the core's lists allow it for the connection that gets it.

**Why:** A photo of a contract lies in a private folder. All other ways to a model are guarded there. One click in a menu would send it to a provider, and what has been sent does not come back.

**How:** `runOcr` determines the vault once (`vaultOfRequest`), and both the check and the reading use it. The check comes before the reading.

**Limits today:** The check judges the connection that is active when the run starts. The core picks the connection again when it sends. If the owner changes it in the moment between, the picture goes to one that nobody checked. ⚠ open. Recommendation: the core judges a picture itself, for the connection the request is bound to, as it already does for the tools of a model.

**Held by:** `ocr-gate.spec.ts` (Deny, Private with and without the switch, unreadable lists, a link to a closed picture, the right vault). Whether a link is followed correctly is tested in the core (`/electron/plugin-host/judge-read.spec.ts`).

| Other rule | Why | Held by |
|---|---|---|
| Never write the text into a note without showing it. | Models make mistakes, and the text goes into the owner's note. | *nothing*: the way through the core's confirmation is the only one in the code |
| Never drop a recognized text because its place is gone. Open it in a new tab. | The owner has waited minutes for it, or paid for it. | `ocr-menu.spec.ts` |
| Never take the line of the click as a fixed number. | A change above it would put the text below another line. | `ocr-place.spec.ts`, `ocr-menu.spec.ts` |
| Judge and read with the same vault. | The same path may exist in two vaults, once private and once not. | `ocr-gate.spec.ts` |

## Architecture decisions

**A model reads the picture, not a recognition program.** Models that see pictures read handwriting far better, and Drey ships no further native part. The price is that the page goes to whoever runs the model.

**The call runs in the main process.** The model interface of the window cannot carry pictures. The price is that the plugin has two parts and passes partial text between them.

**A run has no time limit, only a cancel.** A model on the owner's computer may need minutes, and the owner decides when it has taken too long. The price is that a run that hangs stays until it is cancelled. ([ADR-0014](../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md))

**Text for a note is shown before it is written.** Models make mistakes, and the text joins the owner's note. The price is one more click.

**The recognized text carries no mark.** It is ordinary text of the note, so search and tags find it. The price is that text from a picture in a *Private* folder, put into a note in an open folder, can then be read by every model. The owner sees where it goes, but nothing warns of this.

## Risks and technical debt

- There is no run over many pictures at once, and no folder is watched for new ones.
- **A model that cannot see may still get an enabled row.** What a connection can do is known for the kind of provider, not for the model. The run then fails with the provider's error.
- The menu row also appears for other kinds of picture. The run then answers that the kind is not supported.
