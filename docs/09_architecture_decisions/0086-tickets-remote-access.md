# 0086. A paired phone can work the ticket board through a server that is off until the owner switches it on

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-30 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Crew is the part of Drey in which AI agents work on tickets. The owner wants to
work its board from an iPhone or iPad on the couch: move tickets, start and
steer runs of agents, answer an agent that waits, take over a claimed ticket and
refine a plan. Drey runs on the desk computer. The phone is a remote control,
not a second Drey.

Drey's rule was to have no server. This decision is an opt-in exception to that
rule. The owner planned to split the tickets part from Drey later.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner can work the board away from the desk.
- Nothing is open to the network until the owner asks for it.
- A later host outside Drey can reuse the server and the page.
- The same checks apply to the phone and to the desk.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments. A dash means that nothing was recorded.

### Which process accepts the requests?

| Driver \ Option | A | **A gateway of its own,** next to the board logic | B | **The agent runner,** which already listened on the computer itself |
|---|:-:|---|:-:|---|
| Same checks | **★ 5** | Calls the same commands as the desk | 1 | Had no board logic |
| Nothing open | **★ 4** | The runner stays closed to the network | 1 | It started processes and stopped itself when idle |
| **Total** | **★ 9** | | 2 | |

### How does the phone learn of changes?

| Driver \ Option | A | **Server-Sent Events:** the server sends a stream of messages | B | **WebSocket:** a two-way connection |
|---|:-:|---|:-:|---|
| Works away from the desk | **★ 5** | Passes Tailscale Serve unchanged, the browser reconnects by itself | – | not recorded |
| **Total** | **★ 5** | | 0 | |

One way is all the board needs.

## Decision

Drey Service, the background process of Drey, can run a small HTTP server, the
*gateway*. It serves a web app that the phone adds to its home screen, with no
app from a store. The gateway speaks to an interface that does not depend on
Drey, and every change goes through the same command checks as on the desk.

**Network**

- The gateway is off until the owner switches it on.
- By default it listens only on the computer itself. Tailscale Serve, a
  separate program that makes it reachable over a private network, adds HTTPS.
- The other choice is one address of the local network that the owner picks,
  never all of them. This is plain HTTP, and the settings warn about it.

**Pairing**

- A device is paired with a code, shown as a QR code or typed. The code works
  once and for five minutes, and only one is open at a time.
- The code is to have 128 random bits. This is not built yet: the code is
  shorter today.
- The device receives its own key of 256 bits. Drey stores only a hash of it.
- The owner can revoke a device. A device can be paired as read-only: it can
  change nothing.

**What the gateway checks**

- It answers only requests that name an address it expects, and it checks
  where a write comes from. This stops a web page from reaching it through a
  trick with names (DNS rebinding).
- Every request for data needs a key. Ten failed attempts from one address
  within ten minutes block that address until the ten minutes are over. Through
  Tailscale all devices count as one address, so the block then hits all of
  them.

**What a paired device may do**

- With write access it works the board and the runs. That includes approving
  what an agent asks for and accepting results. It creates, changes and deletes
  profiles of agents, with their instructions, skills and rights to the network
  and to notes. It talks to Pia, Drey's companion for the crew, reads and
  writes notes, and pairs or revokes other devices.
- It reads ticket files, the changes that agents made, chats, profiles and the
  full output of runs. Drey does not send the keys of model providers, but it
  does not search the output of a run for them.
- It cannot change the settings of the gateway, such as the network or the
  switch for bypass.
- The key of the agent runner never leaves the computer, and a device cannot
  set up a ticket repository. Which connection may read *Private* folders is
  the owner's switch at the desk
  ([ADR-0138](0138-private-is-a-connection-flag.md)).
- It cannot start a run in *bypass* mode, in which an agent program drops its
  own questions, or steer one. A separate switch allows this
  (Crew's decision 0099).
- The notes view shows the vault that is active in Drey, without the folders
  that the owner denied or closed to reading. It does show *Private* folders.

**Who did it, and conflicts**

- A change of the board records the actor `owner@<device>`, so the ticket shows
  where a move came from. Controls of runs and changes of profiles are written
  to the service's log instead.
- The web app says which version of a ticket it read. A change is refused when
  the ticket changed since, or while an agent works on it. Open tabs on the
  desk follow [ADR-0060](0060-save-conflicts-and-local-note-history.md): a
  clean tab reloads, a changed one asks on its next save.

## Consequences

- The owner can follow and steer the crew from the phone.
- Drey Service must run and the computer must be awake. Drey itself need not
  run, except for Pia.
- An open port is a new target for attacks. Off by default, pairing and the
  address check keep it to devices that the owner, or a device with write
  access, has paired. A paired device that falls into the wrong hands can do
  what is listed above until it is revoked. Devices that it paired stay until
  they are revoked too.
- On the local network keys and ticket text travel without encryption.
- There are no push notifications on the phone. They would need HTTPS and
  Apple's service, another exception that is left to its own decision.
