# 0177. The Assistant reads a page that needs a browser in a tab of its own, and that tab reaches the web only through a gate in Drey

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner: the tab, the sign, that he does what a page asks of a person, and the gate; limits and interfaces were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

`web_fetch` asks a web address for its text ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md)).
Many pages answer with almost nothing: a script puts the text together in the browser, or the site
first wants to know whether a person is there. The Assistant then has no source, and guesses or gives up.

Drey has web pages in tabs ([ADR-0042](0042-in-editor-web-browser-tab.md)). Nothing of such a page
reached a model, except an element the owner pointed at ([ADR-0158](0158-main-points-at-an-element-of-a-web-page.md)).

A page in a browser is more dangerous than a text that was fetched. Its scripts run on this
computer. They can ask other addresses, among them the owner's router, his printer and the programs he
is just building. `web_fetch` refuses these addresses. A tab has to refuse them too, or the promise that
the local network stays closed is broken.

A *site* is an address with its port. A *gate* is a proxy inside Drey: a program part through which
connections have to go. The *request check* is the question Chromium, the browser engine, puts to Drey before
a request.

## Decision drivers

**Must**

- A page of the Assistant's reaches nothing on this computer or in its network, by no way a page has.
- The Assistant does not pretend to be a person. It does not solve a check, and hides neither its browser nor its address.
- The sign-ins of the owner's own tabs stay out of its reach.
- What a page says is text from others ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).

**Weighed**, most important first

- Pages that only a browser can show can be read.
- The owner sees what happens, and can help or stop it.
- Drey stays as fast to start and does not grow much.
- There is little of our own to maintain.

## Options considered

5 meets the driver fully, 1 hardly.

Where the page is opened.

| Driver \ Option | A | **A tab of Drey**, with a store of its own | B | **A browser beside Drey**, driven from outside | C | **A service** that fetches pages |
|---|:-:|---|:-:|---|:-:|---|
| Pages can be read | 4 | What a browser shows, and what the owner opens there | 4 | The same | **★ 5** | Also from sites that turn others away, by means that are ruled out here |
| He sees it and can help | **★ 5** | It stands beside the chat | 3 | A second window | 1 | Nothing to see |
| Small and fast | 4 | About 1.3 MB in the installer, loaded when used | 1 | A browser of 150 MB or more | **★ 5** | Nothing |
| Little to maintain | 3 | The gate and the bridge to the page | 2 | Its versions and its process | **★ 4** | A contract and a key |
| **Total** | **★ 16** | | 10 | | 15 | |

C also sends every address to somebody else, who then knows what the owner reads.

How the local network stays closed.

| | A | **The request check alone** | B | **The gate, and the check as a second layer** | C | **Rules in the operating system's firewall** |
|---|:-:|---|:-:|---|:-:|---|
| Every way is closed | no | Five ways went past it, see below | yes | A connection that does not come through the gate has nowhere to go | yes | |
| Why chosen, or why not | – | Not chosen: the promise would be false | – | Chosen | – | Not chosen: needs rights of an administrator, and would hold for all of Drey |

Tried in Drey itself with a hostile page and servers on this computer, the check alone let through: a
WebSocket from a service worker, a WebSocket from a shared worker, WebRTC over a TCP relay, the
datagrams of WebTransport, and a name that leads elsewhere when Chromium looks it up a second time. Chromium asks
nobody about the first four, and in the fifth it makes the second look by itself.

## Decision

A for the tab, B for the network.

1. `web_fetch` first fetches plainly, as before. If that brings an error, a refusal or less than 200
   characters of text, it opens the page in a tab of the Assistant's. There is no second tool for it, and the
   question before a page and the Web button hold as before. Only a conversation in the chat panel gets a tab,
   because somebody has to see it. A review, an answer to a comment and a program over MCP get none.
2. The tab belongs to the Web browser plugin, which registers itself as a reader with `ctx.webTabs`. Without
   the plugin the Assistant says what could be switched on.
3. The Assistant's tabs share one store of their own, apart from the owner's. Settings clears it. It signs in to no site
   with the Windows account ([ADR-0199](0199-drey-reaches-the-web-through-the-proxy-the-system-names.md)).
4. One function decides about a site, `SiteGate` in `packages/web-tools`: `web_fetch` asks it for every hop, the
   request check for every request, the gate for every connection. A list of closed sites belongs there and
   nowhere else.
5. The gate listens on `127.0.0.1` only, at a port the operating system picks, and only while such a tab is open. A
   password is made at each start, lies in memory only and is given to this one store, in a request Drey itself makes
   before a page may ask for anything. Whoever comes without it gets nothing and learns nothing.
6. The gate looks a name up, checks every address it has, and connects to exactly the address it checked. It
   refuses what `web_fetch` refuses: loopback, private and link-local ranges in IPv4 and IPv6, IPv4
   written as IPv6, names that end in `.local` and the like, names without a dot. It also refuses the public addresses
   of this computer and the network each of them is in, read anew at every check, for with IPv6 every device of a home has
   a public address. Any other public address may have any port, as in `web_fetch`. An answer of a site that asks for
   the password of a proxy, or that no server may write, is not passed on.
7. It fails closed. If the gate does not start or dies, the store points to an address that does not exist, never to
   a direct connection, and the tab says so. Chromium's habit of going round a proxy for this computer's own names is
   switched off.
8. Connections, the size of a head and the time without a byte are limited, because the gate runs in Drey's main process.
9. The page is driven with playwright-core, over the debugger that Electron has for its own pages. There is no
   debugging port. It is loaded at the first page and attached only while the Assistant works.
10. If a page asks for a person or a sign-in, or refuses, the Assistant lets go of it and a card
    and the tab ask the owner. He does it and presses *Continue*, or goes on without the page. A press or a key of his in
    the page while the Assistant works stops it at once.
    A sign-in in a window of the browser itself (HTTP Basic) cannot be done in Drey, and the card does not offer it.
    No certificate of the owner is sent.
11. Drey remembers on which sites he typed or pressed *Continue* in these tabs, by name, until *Clear*. Another
    conversation asks once, on the same card, before it uses such a site; the program asks, not the model. Which
    names share a sign-in say the cookies. No program can tell a sign-in from another visit for sure, so it asks too often
    rather than too seldom.
12. The tab shows at all times what the Assistant does there, and has a *Stop*. Under the answer stands which page was
    read and when. The program writes that line, not the model, and tells the model which address was really read.

This narrows [ADR-0042](0042-in-editor-web-browser-tab.md), whose tabs all share one store, and extends
[ADR-0063](0063-mcp-client-and-assistant-tool-groups.md) with a second way
to the text of a page.

## Consequences

- Pages that need scripts can be read, and so can those that ask for a person, when the owner is there.
- A site that refuses this browser stays closed. Nobody recognises every check either; then the model can ask for the
  owner with `web_needs_you`.
- What still gets out: a name in a page is looked up, so a page can tell its own name server something in a name. A page
  can also send what it was given to any public address, as every web page can. The page is given nothing of the notes.
  The model, though, writes the address it opens, and could put words of a note into it. The question before an address
  the model made up is open work (`ask-before-sending`).
- What this computer cannot know of itself stays open: the outer IPv4 address of the router, an IPv6 network of the home
  that this computer is not in, and a public address that is handed on into the network. They are public to the gate.
- An address that leads on to a site he is signed in to is loaded before Drey knows where it leads. The question then
  comes before its text goes to the model. A sign-in without a key press and without a card, by a click alone, is missed.
- Behind the proxy of a company the gate hands the connection on to it
  ([ADR-0199](0199-drey-reaches-the-web-through-the-proxy-the-system-names.md)), which says what then stays open.
- Programs of the same user can find the port of the gate. Without the password it is of no use to them.
- Downloads, dialogs, permissions and new windows that nobody pressed for are closed in these tabs.
- playwright-core becomes part of Drey, with a fixed version. Its trace viewer, its tools and everything that
  fetches browsers are left out of the package.
- After a restart of Drey a card that waited is gone together with its unfinished answer.
- The SDK grows with `ctx.webTabs`: version 1.246.
