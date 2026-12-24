# 0069. A model with tools may explore the chosen vaults beyond the sections found for it

| **Status** | Superseded |
|---|---|
| **Date** | 2026-10-11 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md), [ADR-0143](0143-the-model-searches-the-vault-itself.md) |

## Context

The Assistant put the few sections closest in meaning to a question into the
request ([ADR-0055](0055-semantic-vault-retrieval.md)). This suited small
models, but it limited the answers. The model saw no overview, so it could not
tell thin context from a vault that has nothing on the matter. The number of
sections was the same for every question.

The choice of vaults also leaked. The general tools that search and read still
used the active vault, so a model could read content the owner had not chosen.
And ticking one vault kept the vaults of the earlier choice, so both were
searched without a word.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A model that cannot use tools still gets an answer from the notes.
- A capable model can look further.
- Nothing outside the chosen vaults is read.

## Options considered

| Driver \ Option | A | **Sections only,** as before | B | **Tools only:** the model searches by itself | C | **Both:** the sections stay, and a few tools are added |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the answers are limited by a few sections | – | Not chosen: small local models depend on the sections | – | Chosen: a floor for all, more for capable models |

## Decision

The found sections stay, and a model that can call tools also gets a few tools
to list, search and read the chosen vaults (option C).

What followed for everybody who built on it:

- The tools gave an overview of files and headings, a search and the reading of
  one section. Their number of rounds was limited.
- The vaults a model could read were enforced in code, not only asked of the
  model. A call could narrow them, never widen them. This held even when the
  search for sections was off or had failed. Writing was not limited in this
  way.
- Tools that could only read the active vault, such as the one for tasks, were
  withheld when that vault was not chosen.
- Without search by meaning, the tools read the files directly.
- A missing or outdated index was rebuilt in the background. Until it was
  ready, the search covered only the other chosen vaults.

## Consequences

- Answers could reach further than the first sections.
- A turn with exploring cost up to about six more rounds with the model.
- A model without tools behaved as before.
