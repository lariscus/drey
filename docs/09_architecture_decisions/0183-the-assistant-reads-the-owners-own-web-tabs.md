# 0183. The Assistant reads the web tabs the owner has open without asking, and a list in a file of his closes sites

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: reading without a question, the list alone, that it is a text file, and that it holds in code; the places of the check and the rule about addresses were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner has a page open, perhaps one he is signed in to, and asks about it. The Assistant could not see it.
It reads pages only in tabs of its own, which know none of his sign-ins
([ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)).

His own tabs hold what no other page holds: his bank, his mail, his bookings. What the Assistant reads goes to
the provider of the model. A page can also hold orders for a model ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).

## Decision drivers

**Must**

- A site he closed is never read, by no way, also when a page moves while it is read. No word to a model holds this, only code.
- If it is not certain what is closed, nothing is read.
- No address that a model or a page put together from what was read in his tab is opened without his word.

**Weighed**, most important first

- He asks and gets an answer, without a press for each page.
- He can see and change what is closed, without Drey.
- There is one place that decides about sites.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The list alone** | B | **The list, and a press for each page** | C | **Only pages he names** in a list of open sites |
|---|:-:|---|:-:|---|:-:|---|
| An answer without a press | **★ 5** | He asks | 2 | A press for each page | 3 | Each new site first goes on the list |
| He can see and change it | **★ 5** | A text file | **★ 5** | The same | 4 | A long one |
| One place decides | **★ 5** | `SiteGate` | 4 | And the card | **★ 5** | `SiteGate` |
| **Total** | **★ 15** | | 11 | | 12 | |

All three keep the musts. The price of A: a bank he forgot to enter can be read. He knows this and chose A.

## Decision

A.

1. Two tools list and read his tabs. They exist only in the chat with the Assistant, under the switch *Web fetch* and
   while the **Web** button is on. A chat that read private notes, a comment, a review, Pia and programs over MCP get none.
2. The list is the file `blocked-sites.txt` beside Drey's other data: one site a line, `#` for a comment. An entry covers the
   site and everything in front of it. A row in Settings opens it. No tool, no door for programs and no function for plugins
   reads or writes it.
3. If the file is gone, empty, cannot be read or has a line that is no site, no page and no tab is read. A file made anew after it was
   gone holds such a line, so it stays shut until he wrote his sites again. A file with comments alone is a list he emptied.
4. `SiteGate` decides, and reads the file at each question: for his tabs, for each hop of `web_fetch`, for every
   request in the Assistant's tabs, and for pointing at an element ([ADR-0158](0158-main-points-at-an-element-of-a-web-page.md)). Only it can make the pass that a reader needs.
5. The core asks before and after the text is taken. The text says itself, from a world the page's scripts cannot reach, at which address
   it stands. If that is another than was let through, or the tab went elsewhere meanwhile, the text is thrown away.
6. A blocked tab is not in the list a model gets, and not counted. The names of tabs are drawn by chance for each list.
7. Drey's own local pages, such as Mission Control, are closed always. They are told by their ports, so one that runs on a port Drey did
   not start itself is not recognised.
8. The model gets the visible text. Contents of fields, frames and the addresses of links are left out. The chat's file keeps title and
   site, not the text.
9. Once one of his tabs was listed or read, a conversation opens on its own only addresses from the results of a search or from his own
   messages, to the letter. Of a search the addresses of the results count, never a text, for the text repeats the words searched for.
   For an address that only a page names he is asked each time, and the question shows it whole: a page can hold a link for every
   number, and which one is opened tells the number. A program over MCP is asked for at each call, also one set to *Allow*. This
   stands in the chat's file before the model gets the text, and holds for a chat that reads this one. The tools are offered only
   where the caller keeps that mark.
10. In his tab nothing is typed, pressed or changed.
11. In such a chat every link of an answer shows its whole address behind the label. The file of a chat that read text from others,
    opened as a note, loads no picture from the network and draws no diagram.

## Consequences

- The Assistant answers about a page he is signed in to.
- A site he did not enter is open. A typing error that still looks like a site is not recognised.
- What a list or a page says goes to the provider of the model, titles and addresses too, without what stands behind `?`.
- These ways out stay open. The words of a web search go to its provider, as often as the model searches. Which result of a search
  it opens tells the site something. A link in an answer, or an address he agrees to, can carry what was read, and he has to see it there.
- While a turn runs that read the file of such a chat, and none of his tabs itself, its links show their whole address only once the turn is over.
- The file of a chat opened as a note shows a link by its label.
- A note he lets the Assistant write from such a chat, a report too, carries no mark. A chat that reads that note later is not held.
- A program that runs under his account can change the file.
- After a restart only the addresses in his messages are known; the others have to be found again.
- A page that changes its address all the time is not read.
- Extends [ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md) and [ADR-0152](0152-a-change-is-asked-after-text-from-others.md).
