# 0140. A new build of Drey is tried beside the current one on live data, and the owner accepts or rejects it

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-20 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner develops Drey with Drey: they use it all day while the agents of Crew
change its code underneath. Updating the checkout and its packages changed the
program that was running, and a newer build took over the running background
service.

The owner wants to choose between the current and a new version. A build that has
passed the checks is offered in the Drey they run. One click switches to it on the
real data, not on a test vault. If it does not start, the old one comes back by
itself. Inside the new one the owner accepts or rejects it.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The running Drey is not changed underneath.
- A new build is tried on the real data.
- A build that does not start puts the owner back on the old one.
- Trying a build needs no release and no network.

## Options considered

What is run as a build:

| Driver \ Option | A | **The packaged updater** of releases ([ADR-0074](0074-github-releases-auto-update.md)) | B | **A packaged program** made from the commit | C | **A self-contained folder per commit,** started by Electron without packaging |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: it does nothing in an unpacked program, needs a release, and replaces the one installed copy | – | Not chosen: its updater, resources and Windows identity would make it a different program | – | Chosen |

Whether a failed trial restores the data:

| Driver \ Option | A | **Restore a snapshot by itself** | B | **Keep the snapshot for the owner** |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: it ran on slow starts and lock collisions too, and would copy old state over live data, also under a running service | – | Chosen |

## Decision

A **slot**, a folder with a complete build of one commit, is tried beside the
current one, so that the running Drey stays as it is and the old one stays at
hand.

What follows for everybody who builds on it. A **launcher**, a small program of
its own, makes the switch.

1. **Live home.** Slots and state live in a folder outside every checkout, by
   default `Drey-live` beside the main checkout. It can be set with `--home` or
   `DREY_LIVE_HOME`, and must not be put under Drey's application data. The
   launcher does not check this.
2. **Slot.** A slot is built from one commit with its own packages, without the
   network and without the checks of a release. A commit whose package lock
   differs from the checkout's is refused unless forced.
3. **Switch and health.** The state records the current, the previous, the
   tried and the rejected builds. The launcher does the switch, never the
   program that is replaced, and only one switch runs at a time. Going back
   goes one step.

   A build is healthy when its window is shown and its plugins are loaded and,
   if a service ran before, it has taken over or started one. By default it has
   180 seconds for the first and 120 for the second. If a tried build fails
   this, it is closed and the current one is started again. If its window has
   shown and it is only slow, or it does not close, it runs on as the trial
   with a warning. A window the owner can see is asked to close, not killed.
   Only a trial that never showed its window is ended by force. A current build
   that starts slowly is never closed. If a step fails after the old program
   has closed, the switch is called off and the current build is started again.

   **Accept** makes the tried build the current one and the replaced build the
   previous one. Builds older than that are removed.
4. **Service.** The background service changes only when its code changes. One
   that is set to end with Drey is always replaced. If the service stays,
   agents work on during the switch. If it has to change, the switch is refused
   while agents run, unless forced. A service of another build is not handed
   over in the usual way: the build of the live home takes over the running
   service.
5. **Data.** Before a try, settings and state of Drey are copied, not the
   vaults, notes or tickets. The copy is never restored by itself. The two
   newest copies are kept.
6. **Reject** goes back to the current build, which then opens the tickets
   named in the rejected commits again with the owner's reason. A build that
   names no ticket is only recorded. The merges are not reverted.
7. **Offer.** The newest head of a set branch that passed the checks and is ahead
   of the current build is offered, unless it was rejected. It is described by
   the subjects of its merges.
8. **Crew.** The live home counts as a folder of the owner, with the rules for
   agents of Crew's decision 0139. The marks
   that tell a program it belongs to a live build are removed from agents,
   terminals and tests.

## Consequences

- A broken build usually costs one restart. If the current build itself does not
  start, or the launcher is cut off in the middle of a switch, the owner has to
  step in.
- Changes to data stay when a build is rejected. A migration is not undone.
- A trial whose window hangs stays until the owner rejects it.
- Each slot takes about 1 GB, most of it packages, and about two minutes to
  build. Old slots are removed, but those still in use are kept.
- A commit that changed the package lock needs a checkout with its packages
  installed first.
- Not part of this: packaging and installer, a setting for where the engine keeps
  its files, and the takeover of the service outside the live home.
