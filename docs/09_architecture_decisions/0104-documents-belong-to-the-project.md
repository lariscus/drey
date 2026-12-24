# 0104. Documents that steer the work belong to the project, in a folder of a vault

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-16 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Crew is the part of Drey in which AI agents work on tickets. A plan could name a
document, say a concept, that no code wrote and no place could hold. This showed
with a project that has no repository.

A document could not simply lie beside the ticket. The ticket store owns that
folder (Crew's decision 0103), and an agent works
on a temporary copy of the ticket that is taken back after the run, so a file
beside it is lost. The folder of the tickets is closed to the tools that read
and write notes. A copy of the repository that is made for one ticket ends with
the ticket, while one concept spans many tickets, and a project without a
repository has no such copy.

A *vault* is a folder of notes that Drey knows. An agent already had a checked
way to write into one.

## Decision drivers

**Weighed.** No order of importance was recorded.

- An agent can reach the document under the rights that already exist.
- The owner sees and edits it like any note.
- It outlives the ticket.
- It works with and without a repository.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments. A dash means that nothing was recorded.

| Driver \ Option | A | **A folder of the project** in a vault | B | **Beside the ticket** | C | **Under the tickets folder,** per project | D | **Only in the repository** |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Existing rights | **★ 5** | Served by the note tools | 1 | An agent cannot write there | 1 | Would need a second way to write beside the rights | – | not recorded |
| Seen and edited | **★ 5** | Files, search, editor | 1 | Not in Files or search | 1 | Not in Files or the editor | – | not recorded |
| Outlives the ticket | **★ 5** | One place per project | 1 | Lives and dies with a ticket | 4 | Kept with the board | 1 | Ends with the branch |
| With or without repository | **★ 5** | Both work | – | not recorded | **★ 5** | Needs no vault | 1 | Nothing for a project without one |
| **Total** | **★ 20** | | 3 | | 11 | | 2 | |

The totals of B and D leave out rows with no record. The best score there would
not change the order.

## Decision

The project names one folder for its documents, and that folder lies in a real
vault. So the documents show in Files, search and backlinks, open in the normal
editor, and an agent writes them through the note tools under the rights that
already hold ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md),
[ADR-0094](0094-vault-mcp-served-by-drey-service.md)).

A project is a workspace today ([ADR-0116](0116-the-workspace.md)).

- The workspace definition names the folder (`docs`), and the owner sets it in
  the settings of the workspace.
- The folder lies in the workspace's main folder, the vault that its agents may
  write.
- The folder must lie inside that vault, not in the folder of the tickets or of
  the chats and not in a folder that starts with a dot.
- A folder that breaks these rules means that there is no document folder. No
  other place is used instead. Today the workspace itself refuses only an empty
  folder and one that leads out with `..`. The other rules are checked only
  when a new concept is made.
- An agent writes there only if its profile may write notes and its run is not
  read-only. The right to write notes covers the whole main folder. The
  document folder is what its instructions name.
- Without a folder the instructions tell the agent to write no documents, and
  its plan is the only product.
- The folder is made with the first document.
- A document that ships with the product, such as a README, is code and stays in
  the repository. A document that steers the work, such as a concept or
  research, belongs to the project.
- The ticket lists its documents, and the instructions of a run name the folder
  and the list.

## Consequences

- A document outlives its ticket and is shared by all tickets of the project.
- A project has to name a folder once before an agent can write a document.
- Crew has no action today that adds a document to a ticket's list. It can be
  written into the ticket by hand.
- The main folder of a workspace may also be its repository. Then the two kinds
  of documents end up in the same place.
