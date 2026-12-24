# 0148. A question that waits for the owner has one form, and code checks it

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Agents and assistants ask the owner questions while he does something else. He
comes back hours later, often from another project. What he then reads is one
sentence out of the middle of somebody's work. He has to open the ticket and
read on before he can answer.

The instructions already tell each asker to explain itself. Models follow them
sometimes. A question without a reason or without options reaches him all the
same, and nobody notices before he does.

The askers do not share code: Crew's agents run in Drey Service, the background
process, in four different programs, and other plugins may ask too. A plugin
reaches the core only through shared code and the plugin SDK
([ADR-0044](0044-runtime-plugin-system.md)). The question card there draws what
it is given and knows a title, a text and answers.

## Decision drivers

**Must**

- A question is never lost, also when it is badly asked.
- The rule holds for every asker, whichever model and program it runs on.

**Weighed**

- The owner can decide from the question alone.
- Little work for the asker and few extra turns.
- One rule in one place.
- An asker outside the core can use it.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Better instructions:** the prompt describes the form | B | **A tool with required fields:** the program refuses an incomplete call | C | **A form and a check in shared code:** each asker is read into the form, and code returns what is missing |
|---|:-:|---|:-:|---|:-:|---|
| Decide from the question alone | 2 | Holds as long as the model listens | **★ 5** | No field can be left out | 4 | Every gap is found, two returns at most |
| Little work for the asker | **★ 5** | No extra turn | 4 | A refused call is repeated at once | 3 | A return costs a short turn |
| One rule in one place | 1 | One text for each asker | 2 | One tool for each program | **★ 5** | One function |
| Usable from outside the core | 3 | A text to copy | 2 | Only where tools can be added | **★ 5** | Through the plugin SDK |
| **Total** | 11 | | 13 | | **★ 17** | |

**Ruled out:** to refuse an incomplete question for good. A weak model would go
round in circles while the owner believes that nothing waits.

## Decision

The core defines one form for a question that waits, `DecisionAsk`, and one
function that checks it. Every asker is read into that form, and an incomplete
question goes back before the owner sees it.

It is the only place all askers pass, and a rule in code does not depend on what
a model remembers.

1. The form has a title that is a question, what it is about, what happens
   without an answer, the exact question, two to four options with a reason
   each, and one recommendation. How much depends on it, an effort for each
   option, a date and files to look at are optional.
2. The check names all faults at once. It is pure: no model, no file. What only
   the asker's side can know, such as which paths exist, is handed to it.
3. The form and the check know no asker. The core names no assistant and no
   plugin in them.
4. Whoever takes a question stores it before the first return. It returns it at
   most twice. After that, or when the asker is gone, the owner sees it with its
   gaps named, and he can answer it.
5. The answer goes from code to the asker, word for word. No model passes it on.
6. The core draws the card, `ui.createDecisionCard`. The facts around it and the
   buttons belong to the place that shows it.

The check does not tell whether a text is understandable. The place that shows a
card therefore offers a way to ask for a better explanation.

## Consequences

- The owner reads a question that explains itself, or sees what is missing.
- A question can cost up to two short turns more.
- A model that never learns the form reaches him late, but it reaches him.
- The limits of the form are a contract. A stricter limit sends questions back
  that passed before.
- The plugin SDK has the form, the check and the card to keep stable.
- An asker that already has a question tool of its own, such as Drey's
  assistant, keeps it until it is moved to the form.
