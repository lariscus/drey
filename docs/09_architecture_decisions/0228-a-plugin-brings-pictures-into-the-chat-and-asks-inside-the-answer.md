# 0228. A plugin's tool can show the model a picture and ask the owner inside the answer, and Blender is an ability of Pia

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: Drey with Pia is his one surface, also for the 3D model of his flat, so Blender belongs in the one chat. The rules and the form were worked out on that |
| **Supersedes** | none. Changes rule 8 of [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) for a tool that asks by itself, and builds two things: *a question that waits inside the answer*, which that record left out, and a picture in an ability's answer |
| **Superseded by** | none |

## Context

"Find me a sofa up to 2.20 m, put it into the living room and add it to the shopping list" needs the web, the notes and Blender in one chat. Blender had a conversation of its own with its own thread, turn and binding. The web was missing there, and Blender was missing in the chat.

An ability ([ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)) could not hold it as it was, for two reasons:

- **It answers with text only.** Whoever changes a room has to look at it. The tool loop already carries pictures for `vault_look` and `web_picture` ([ADR-0186](0186-the-assistant-may-send-a-model-a-picture.md)); an ability had no way in.
- **What changes something waits on a card after the answer.** Work in a scene is change, look, correct, look. If each change ended the answer, she could never see what she did.

When there are several drafts, the owner chooses by looking. The question card ([ADR-0148](0148-a-question-that-waits-is-checked-by-code.md)) had words only.

## Decision drivers

**Must**

- Code is shown before it runs, and nothing of a *Private* folder reaches a model that may not read it ([ADR-0141](0141-one-read-point.md)).
- Pictures obey the rules of the text they come with.
- A plugin built for the SDK as it is keeps working without a change.

**Weighed**, most important first

- She can change and look within one answer.
- One chat, one set of rules for a turn.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The Blender chat gets the web** and the notes as well | B | **An ability with cards**, as every change of an ability | C | **An ability that asks by itself**, inside the answer |
|---|:-:|---|:-:|---|:-:|---|
| Change and look in one answer | **★ 5** | As it is | 1 | Each change ends the answer | **★ 5** | The tool waits for the click |
| One set of rules | 1 | Every rule for a turn stands twice | **★ 5** | The rules of the chat | 4 | The rules of the chat; the plugin asks |
| Little to build | 1 | Web, sources and memory a second time | **★ 5** | One registration | 4 | One field and its rule |
| **Total** | 7 | | 11 | | **★ 13** | |

**Ruled out:** a picture as Base64 in the text, because it would stand in the chat's note and no model reads it; a file in the workspace for each look, because the owner did not ask for one.

## Decision

Option C.

1. **A picture in an answer.** `AbilityAnswer.picture` holds the bytes, a name and, where it lies in one, the file. Drey draws it anew as every picture for a model, counts it with the others of the answer, and shows it to a model that sees. Another model reads that it saw none. The owner sees it under the step. It is judged with the text of its answer: where that is held back, the picture is too. The chat keeps only which picture it was.
2. **A tool that asks by itself.** `AbilityTool.asksItself` says that the plugin puts the question while the call runs. A call that *changes* then needs no card. It keeps its card where the message came from a page outside Drey, because nobody sees a dialog there, and where `asks` wants one. A call that *deletes* always has its card.
3. **What the plugin needs to ask rightly** goes with the call: whether the chat is bound (`AbilityCall.private`) and the sources of text from others.
4. **Blender is such an ability.** Its tools come with its guide. Her code and a project script are asked as before: *Always allow* holds for one running Blender and is not offered after something private or after text from others. A changed property is asked after text from others.
5. **A scene is as private as what is in it.** It counts as private when something of a *Private* folder was brought into this Blender, or when its open file lies in such a folder. It binds the chat. A model that may not read private gets neither text nor picture of it, and nothing runs.
6. **A picture beside an answer of a question.** She names a file of the workspace or a picture she was shown in this chat. The read point judges the file for her model, as for every tool. The answers stand side by side; a click shows one large and picks nothing.

## Consequences

- One chat has the web, the notes and Blender. The conversation of the plugin, its thread and its turn are gone.
- **What the web costs.** Once she read a page, each piece of code is asked, for the rest of the chat. That is the price of a page that can dictate code.
- A plugin that sets `asksItself` and does not ask changes something without a click. Plugins are trusted code ([ADR-0044](0044-runtime-plugin-system.md)); the rule protects from a misled model, not from a plugin that lies.
- A program over MCP can use the Blender tools as those of every ability. Code asks there too. It gets no pictures.
- A picture that lies in no file can be shown as long as Drey remembers it: the newest 24, until it ends. After that its place says so, and the answer stays readable.
- On a page outside Drey a question has its words and no pictures.
