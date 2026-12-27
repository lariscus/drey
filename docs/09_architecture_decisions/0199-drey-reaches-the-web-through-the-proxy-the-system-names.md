# 0199. Drey reaches the web through the proxy the system names, and the gate hands its connections on to it

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: Drey has to work where only a proxy leads to the web; the way was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

In many companies a computer reaches the web only through a *proxy*, a server that fetches on its behalf. Windows
names it, or a *PAC file* does, a small script that says for each address which proxy to take. Often the proxy wants
the Windows login, and often only the proxy can look up a name from outside.

Chromium, the browser engine in Drey, knows all of that. Two parts of Drey do not. The `fetch` of Node, which asks
the models, the search and `web_fetch`, knows no settings of the system. And the tabs of the Assistant go out through
a gate of Drey's own ([ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md)), which connects directly.

## Decision drivers

**Must**

- A page of the Assistant's reaches nothing on this computer or in its network that Drey can recognise.
- No password of a proxy is asked for or kept.
- What goes to a model on this computer or in its network goes to no proxy.

**Weighed**, most important first

- It works with what companies have: PAC files, the Windows login, names only the proxy knows.
- Nothing has to be set in Drey.
- There is little of our own to maintain.

## Options considered

How the tabs get past the proxy. 5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The gate hands on:** it decides as before, then goes through the proxy; Chromium logs in for it | B | **Chromium goes to the proxy itself**, with rules in a PAC file of Drey's | C | **The gate hands on, with a proxy and a password in the settings** |
|---|:-:|---|:-:|---|:-:|---|
| Works with what companies have | 4 | All but a proxy that takes a Kerberos ticket only | **★ 5** | All | 2 | No Windows login, no PAC file |
| Nothing to set | **★ 5** | | **★ 5** | | 1 | |
| Little to maintain | 3 | The door for the login | **★ 4** | The rules | **★ 4** | |
| **Total** | 12 | | **★ 14** | | 7 | |

B fails a must: a PAC file cannot ask Drey, so neither the owner's list nor a look at the address of a name would hold
for the sockets Chromium tells nobody of. C keeps a password. So A.

For Drey's own `fetch` there is no gate to keep. There Chromium's network does the whole request.

## Decision

1. Chromium is asked for the way to each address (`session.resolveProxy`), so the settings and the PAC file of the
   system hold. Drey has no setting for it. Without a proxy nothing changes.
2. The gate decides first, as [ADR-0177](0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md) says. An allowed connection then goes to the first proxy that answers. A proxy
   that says no, or nothing, is not passed by. A direct connection is made only where the system names one and no
   connection to a proxy came about, and only to an address that was checked. A proxy of a kind the gate does not speak
   (HTTPS, SOCKS) may well be there, so nothing is connected directly past it.
3. A name that has an address here is checked by it, also behind a proxy. A name without one is let through only where
   a proxy is named for it, and then goes to that proxy or nowhere. Private addresses written as numbers and
   names without a dot stay closed.
4. The proxy gets the name, not the address that was checked: companies decide and log by name.
5. Where a proxy wants a login, Chromium gives the one of Windows by itself. Node cannot. So Chromium asks for the
   site through a door on this computer that hands its bytes on to the proxy, and when the proxy agrees, the gate goes
   on with that connection. The door serves only a request the gate is waiting for. Any other login is not given, and the
   tab says so.
6. Every `fetch` of the main process goes through Chromium's network where the system names a proxy, else through Node
   as before. This computer, private addresses, local names and every name that leads to a private address here always
   go directly. The way is asked for anew at every address a redirect leads to. At a redirect to another address every header that can hold a key is dropped, with a proxy or without, and a body
   that was sent with a key goes no further: the request fails.
7. The Windows account signs in to the proxy only, to no site. Chromium does that by itself where Windows counts a site
   to the intranet, and Electron's setting for it would hold for the owner's own tabs too. So the store of the
   Assistant's tabs drops an answer that asks for it, before Chromium replies. Chromium shows nobody the
   sockets of service workers and shared workers: the first may open none, the second are off in these tabs. A service
   worker keeps the rules it was installed with, so those of an earlier run are removed before the first page.

## Consequences

- Models, search, `web_fetch`, tool servers over HTTP and the Assistant's tabs work behind a proxy, also behind one that
  opens encrypted traffic with a certificate Windows trusts.
- **What is left open.** A name this computer cannot look up may lead into the company's own network, and Drey cannot see it.
  The proxy may also look up another address than the one checked here. Then only the rules of the proxy keep a page of
  the Assistant's away from there.
- The proxy sees which sites are read, as it does for every browser of the company.
- For the tabs, a proxy that takes a Kerberos ticket and nothing else stays closed: the ticket would be made out to the door.
  Proxies of the kinds HTTPS and SOCKS stay closed to the tabs too. Drey's own `fetch` has neither limit.
- A site that offers the Windows login besides another one cannot be read in the Assistant's tabs. The owner can open it in
  a tab of his own.
- A server that answers `101` and then nothing looks to Drey like one that is still thinking. *Stop* ends it.
- A page of plain `http:` behind a proxy with a login costs one more request, a `HEAD` for the start page of its site.
- Programs Drey starts, such as Git or a command-line assistant, find their proxy by themselves.
