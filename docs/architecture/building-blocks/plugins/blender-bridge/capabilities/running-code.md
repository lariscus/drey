# Running Python in Blender

The model wants to run three lines of Python, or you start a script from the Files panel. You are asked, you say yes. How can you be sure that exactly this code runs, in exactly the Blender you meant?

## The idea

There are two kinds of Python that Drey sends to Blender.

**The plugin's own programs.** "Set the property *lamp_warm* to true" is a program that was written here. The name and the value are not put into its text. They travel beside it as data, which the program reads. A value such as `true; delete everything` is therefore only a strange value and never becomes code. These programs run without a question.

**Code from elsewhere.** This is what a model wrote (`blender_execute`), or a script of your project (`blender_run_script`). It can do everything you can do. For this you are asked.

Your yes is like a signature on a letter: it is valid for this text and this receiver.

- **This text.** A script is read once, before you are asked. What was read then is what is sent. If somebody changes the file while the question stands on the screen, the old text runs, the one your yes was about.
- **This receiver.** If you close Blender and open another file while the question stands, the code must not run there. It is refused, and you are asked anew.

## Who takes part

```mermaid
flowchart LR
    CALL["The model, or you<br/>in the Files panel"] --> TR["ToolRunner"]
    TR -->|"may it be read?"| RP["Read point (core)"]
    TR -->|"must I ask?"| AP["ApprovalPolicy"]
    TR -->|"ask"| WQ["WindowQuestions"]
    WQ --> DLG["registerApprovals<br/>dialog in the window"]
    TR -->|"run it there"| BS["BlenderService"]
    BS --> BL["Blender"]
```

*All callers take the same way. None of them asks on its own.*

| Component | Decides | Does not decide |
|---|---|---|
| `ToolRunner` | the order: judge, read, ask, run | whether a question is needed |
| `ApprovalPolicy` | whether an earlier yes still counts | what you are shown |
| `WindowQuestions` | that every question gets an answer, a no if nobody can see it | what the answer means |
| Read point of the core | whether the model of this conversation may see the script | whether it may run |
| The carrying program in Blender (`approvedCodeProgram`) | whether this is the Blender the yes was for | |

## The flow

### A script runs

```mermaid
sequenceDiagram
    actor Y as You
    participant T as ToolRunner
    participant P as ApprovalPolicy
    participant B as Blender
    T->>T: judge build_sofa.py, read its text
    T->>B: which Blender are you?
    B-->>T: number 7f3a, version 5.3
    T->>P: this text, this Blender: ask?
    P-->>T: yes, ask
    T->>Y: Run build_sofa.py in Blender 5.3?
    Y-->>T: Run
    T->>B: only if you are 7f3a: run this text
    B->>B: I am 7f3a, run it
    B-->>T: what it printed
```

*Text and number travel together with the code. The comparison happens inside Blender, right before the code starts.*

### Blender was restarted while you were asked

```mermaid
sequenceDiagram
    actor Y as You
    participant T as ToolRunner
    participant B as Blender
    T->>B: which Blender are you?
    B-->>T: number 7f3a
    T->>Y: Run this code?
    Note over B: closed, and started again
    Y-->>T: Allow once
    T->>B: only if you are 7f3a: run this text
    B->>B: I have no such number, run nothing
    B-->>T: another Blender
    T-->>Y: Nothing ran, Blender was restarted
```

*Drey did not have to notice the restart. The new Blender itself refuses.*

### Step by step

1. **The file is found and judged** (`ProjectContext`). It must be a `.py` in the active vault. The core says whether the model of this conversation may see it. If not, you are not even asked. A file with a second name on the disk (a hard link) is refused, since its other name could lie in a closed folder.
2. **The text is read.** From here on only this text counts.
3. **Blender is asked who it is.** The add-on has nothing that tells one running Blender from another. So a program of the plugin (`instanceProgram`) leaves a random number in the memory of the process at the first question and reads it again later. A new process has none.
4. **`ApprovalPolicy` looks for an earlier yes.** For a script the yes is kept under vault, path and a checksum of the content.
5. **You are asked.** You see the text that will run, for a script with its path. Characters that would make it look like other code are written out. The question names the version of the Blender it will run in.
6. **The text is sent with the number.** The carrying program compares the number first. Then it runs a script like a main program, with its folder in the search path.
7. **The answer comes back:** the end of what was printed, up to 8,000 characters, for a script 4,000. If the code ends itself with `sys.exit`, this ends the code and not Blender. An exit code for a failure is reported as a failure.

Comparison and code are one request. No restart can slip in between, as it could if Drey compared first and sent the code afterwards.

## How long a yes is valid

| You chose | Valid for | Ends |
|---|---|---|
| *Allow once*, for code | this one time | at once |
| *Always allow*, for code | all code of a model in this running Blender | with this Blender, with Drey, when the panel or a new message finds no usable Blender, or when the address changes |
| *Run*, for a script | this script with this content, in this running Blender | as above, or when the script changes |
| any yes in a conversation that has read something private | this one time | at once; *Always allow* is not offered |

There is no switch in the settings that allows it forever.

### A yes belongs to one running Blender

The policy keeps answers for one address together with one number. If either is new, all answers are dropped. If another Blender took over while a question was open, a yes is not remembered.

### Who can answer

A question waits without a limit as long as you can see it. If nobody can see it any more, it counts as a no at once: the window was closed, reloaded or crashed, or the plugin was stopped. When you press Stop, the turn that asked ends and the dialog closes. Otherwise a turn would wait forever for an answer that cannot come. `Escape` and a click beside the dialog are a no as well. An answer that was not offered, such as *Always allow* for a script, is a no too; `BlenderBridge` checks this.

## What your yes does not cover

- **Other files.** A script can load further scripts from its folder. They are not shown and not compared.
- **What it prints.** The code can read any file of yours, and the last part of its output goes to the model. The core does not judge it again.
- **Being stopped.** Once it runs, Drey cannot stop it ([the connection](connection.md#when-one-side-ends-in-the-middle)).

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Run code only through `ToolRunner`** ([INV-BLENDER-01](../README.md#inv-blender-01-python-runs-in-blender-only-as-the-plugins-own-program-or-with-the-owners-approval)). | A second way would not ask. | No test looks for a second way |
| **Send the text that was read before the question.** | The file can be changed while you read the question. | `tool-runner.spec.ts` |
| **Compare the number inside Blender, together with the code.** | Any check before it leaves a moment for a restart. | `python.process.spec.ts`, `main.spec.ts` |
| **Arguments of a program travel as data.** | A name with a quotation mark would become code. | `shared.spec.ts` |
| **A question nobody can see is a no.** | Never run by accident, never wait forever. | `window-questions.spec.ts`, `approval-dialog.spec.ts` |
| **A bound conversation is asked every time, and its answers are not kept.** | Its code can carry private content to any place. | `tool-runner.spec.ts`, `shared.spec.ts` |
| **After [text from others](../../../../capabilities/text-from-others.md) code is asked every time**, *Always allow* or not. | A page could have written the code. | `tool-runner.spec.ts` |
| **After text from others a ticket for Crew and a changed property are asked too**, with everything they hand on (`confirmCall`). | A page could have written the order. | `tool-runner.spec.ts` |
| **After the question, look whether the conversation still exists.** | You may have started a new one meanwhile. | `tool-runner.spec.ts` |

## Where a change goes

- **Another kind of code to run:** a new `ApprovalKind`, what names it, a case in `ToolRunner` and a text for the dialog.

## Architecture decisions

- [No limit for answers, but everything can be ended](../../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
- [One place decides what is read](../../../../../09_architecture_decisions/0141-one-read-point.md)
