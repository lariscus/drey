# 0193. The Assistant uses a tab of the owner's only after his release, and on a foreign site it still asks before it fills in or presses

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner, by approving the concept with its pictures: a release on a card, everything in an app of his own. The coordinator: on a foreign site everything filled in or pressed is asked, which the owner has not confirmed yet. How a release is held and checked was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The Assistant reads the owner's own tabs ([ADR-0183](0183-the-assistant-reads-the-owners-own-web-tabs.md)) but cannot go on from there: open *Change booking*, or try out the
app he is building on this computer. In its own tabs it asks before each form ([ADR-0189](0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md)). They know
none of his sign-ins and do not reach this computer.

In his tabs he is signed in. A press there acts in his name, and a page can hold orders for the model.

## Decision drivers

**Must**

- Nothing is used without his press for this tab, held by code.
- What he reads in one site does not leave through another.
- His own mouse and keys go first.

**Weighed**, most important first

- On a foreign site nothing is sent or changed by mistake.
- An app of his own can be tried out without a question at each step.
- He understands what he releases.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A release, by where the page comes from** | B | **A release, and code tells harmless presses from others** | C | **A card for each step, no release** |
|---|:-:|---|:-:|---|:-:|---|
| No mistake on a foreign site | **★ 5** | Every form is shown | 2 | A script can send with any button | **★ 5** | Every step is shown |
| Trying out an app | **★ 5** | One question | 4 | A question at each *Delete* | 1 | A question at each step |
| He understands it | **★ 4** | Two cards, each with what it means | 2 | Nobody can say what counts as harmless | **★ 4** | Nothing to understand |
| **Total** | **★ 14** | | 8 | | 10 | |

## Decision

A.

1. One tool, `web_tab_use`, only in the chat with the Assistant, under *Web fetch* and while the **Web** button is on. A note, an errand, a comment, a review and a program over MCP never get it.
2. A release is made in one place, from his press on a card Drey issued and that is answered once. All of the card but *Its reason* is Drey's own text. It lies in memory only.
3. It holds for one chat, one tab and one origin: scheme, name and port. For an app on this computer it holds for every tab at that origin. That is only `localhost`, `127.0.0.1` and `[::1]`.
   These are different addresses: a release for one is none for the others. Drey's own local pages and the sites on his list can never be released.
4. An address in his network counts as a foreign site if it is a private number: `10.x`, `172.16.x` to `172.31.x`, `192.168.x` or `fc00::/7`. The card says so and has a tick *This is my own app*, off at each new card.
   With it, 6 holds for this one tab, until it closes or leaves the address, and the card says that before he allows it. A name such as `intranet` or `erp.firma.local`, and every other local address, is read but not used: nobody can say here which computer answers to it.
   A release for a number also ends when the computer wakes up, and at the next step once its own addresses have changed: another computer can have that number there.
5. **On a foreign site** a link opens without a question if it stands on the page, stays on the site and no link to that address says an action, in its words or in the address, such as *cancel* or *sign out*, in English or German. A link without words is asked about.
   It is opened by its address, so no script of the page hears a press. Everything else shows the card of [ADR-0189](0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md): each field, each button, and an address the model made up.
   There is no search without a question.
6. **In an app of his own** nothing is asked, except: a form that goes to another site or holds a file, and everything, a press too, once this chat read a tab of another site: a page can draw a keyboard.
7. The rule in 5 and 6 stands in one file, `own-rule.ts`; the words of an action in `link-words.ts`.
8. Passwords, codes, keys, payment details and file fields stay closed everywhere. Of other fields the model is told a choice, a date, a short number, and a text that he or the Assistant filled in since the release.
   That text is told as long as it stands there: what the page puts in its place is the page's again. Of every other text it hears only *filled in*, and the same of what looks like a card number, an IBAN or a key, also in a choice, whatever the field is called.
   In an app on this computer, released with everything, it is told the other texts too: else nobody can try it out. A number in his network has no part in that.
9. His own press, key or scroll in the page, and his use of the toolbar, pause the work before the next letter or press, also between two steps of one answer. *Continue*, or his next message, lets it go on.
   A press in a page of another site inside this one is not told to Drey. It shows by the focus that goes there, and by the browser counting the page as used: within a second, or within six where the Assistant pressed shortly before.
10. If a step of the Assistant leads to another origin, by a link, a script or a redirect, also to another port, the request is stopped before it goes out and the release ends. The next tries are stopped too, until he presses or types in the page or uses *Back*, *Forward* or the address in the toolbar, also when the release is over. A scroll, a reload and a press in a page inside this one pause the work, but do not free the page. Only a site the card named, and he agreed to, may be reached.
    A window the page opens then does not become a tab: a page of the same site loads in this one.
11. It ends with *Stop*, in the toolbar or in the chat, with a page of another site in the tab, when the tab closes, when another chat gets the tab, when its chat is deleted, renamed or moved, and with Drey. That of an app does not end with the page or the tab: it survives a reload and a closed tab.
12. The toolbar says *Assistant may use this tab* as long as the release stands.

## Consequences

- The Assistant can open the page behind a booking and prepare a change, and try out an app without a question at each step.
- **What stays open on a foreign site:** a badly made page that changes something by a plain link, with words that name no action, is changed without a question.
- In an app of his own a wrong press can delete data. The card says so in bold.
- Another program that takes the port of the app while the release stands gets its rights. A release therefore never outlives Drey.
- Two pages of one origin are not told apart, such as two users of one host.
- Listing the tabs does not count as reading one, though titles can say something. The record of another chat that read a tab counts as a tab of another site.
- An app that signs in at another address, or uses two ports, costs a release each time it comes back.
- A model that has to change a text of the page cannot see it first, unless he or the Assistant wrote it.
- A page can send by itself, by a script, what was typed or pressed. Only its pages, not its requests, are stopped at another origin.
- After his own press or key a page can send what was typed into it, also what the Assistant typed: then where it goes is his doing, and nobody can tell the two apart.
- Extends [ADR-0183](0183-the-assistant-reads-the-owners-own-web-tabs.md) and [ADR-0189](0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md).
