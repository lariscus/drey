# 0189. The Assistant works with a page only after a yes to what it would send, except search forms where the owner allowed them

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: reading needs no question, working with a page only after his release on a card, no solving of checks, no disguise, no way round a paywall. The two tools, what counts as a search and the comparison after the yes were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Many answers stand behind a form: a date, two adults, *Show sailings*. The Assistant reads pages in tabs of its own
([ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)) but could not fill in or press anything there.

A form can also book, pay or send his name. Many pages tell their server each letter at once, before any button is pressed. The model can be
wrong, and a page can hold orders for it ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).

## Decision drivers

**Must**

- Nothing is typed or pressed that he did not allow. Code holds this, no word to a model.
- What he allowed is what happens, also when the page changes meanwhile.
- Passwords, codes and payment details are his alone.

**Weighed**, most important first

- He is asked little enough that he still reads each question.
- He understands what he is asked.
- It works with the pages there are.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **One question for each form**, with everything in it | B | **A question for each step** | C | **A yes for a whole site** |
|---|:-:|---|:-:|---|:-:|---|
| Few questions | 4 | One, none for a search if he set that | 1 | Four for three fields and a button | **★ 5** | One a site |
| He understands it | **★ 5** | The form as it would go out | 2 | Pieces of it | 1 | Not what will be sent |
| Works with pages | 4 | A field that appears later is a second question | **★ 5** | Every one | **★ 5** | Every one |
| **Total** | **★ 13** | | 8 | | 11 | |

C fails the first must as soon as a site has more than one form.

## Decision

A.

1. Two tools: `web_page_open` opens a page and lists its fields and buttons, `web_page_use` fills in fields and presses one button. They exist only in the
   chat with the Assistant, under the switch *Web fetch* and while the **Web** button is on. An address is opened by the rules of `web_fetch`.
2. Before the first letter a card shows every field of the form, those that stay as they are too, and the button, which is outlined in the page.
   It is answered with *Deny* or *Allow once*. There is no lasting yes, and *Continue* in the toolbar does not answer it.
3. After the yes the page is read again. If the page, a field, a value or the button differs, nothing is done and he is asked anew.
4. A press lands only on the button he saw: if another element comes under the mouse, the press is swallowed.
5. A field for a password, a code or a payment is never filled in, and what stands in it is not told. Frames and file fields are not touched.
6. A search goes without a question only where he switched that on in Settings, which is off at first. Code decides what is a search: the form holds
   dates, numbers, choices and search words alone, it is not posted, and its button says that it searches. Words and numbers of more than four digits must stand in his own
   messages. Anything unclear is asked.
7. Even then there is a question on a site where he may be signed in, in a tab he used himself, and in a chat that read one of his own tabs.
8. If a press without a question makes the page post a form after all, that request is stopped, and in this tab he is asked from then on.
9. *Stop*, or his own press or key in the page, ends the work between two steps.

## Consequences

- The Assistant can look up a price for a date, and send a reservation he approved.
- What is a password or a payment is told by the kind of the field and its words, in English and German. A field that is named otherwise is shown on the card like any other.
- A page's script can send more than the form shows, and to another address. The card shows what is typed, not what the page makes of it.
- With the switch on, a site learns date, number and choice of a search. A script that sends without posting a form is not recognised.
- What he typed into the page himself stands on the card but is not told to the model.
- Extends [ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md).
