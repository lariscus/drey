# 0141. One set of rules judges every reader, and a conversation that read Private stays with trusted readers

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-21 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner marks folders ([ADR-0130](0130-the-gate-of-pias-access.md)) and trusts
connections to models ([ADR-0138](0138-private-is-a-connection-flag.md)). A
reader is whoever wants a file for a model: the request of a chat, an agent, or a
program connected to Drey.

"Who may read" and "which model is this" were decided in different places: the
window, the main process, the plugins and Crew. A change of the rule meant
changing many places, every review found one more, and the model was often taken
from the settings instead of from the running request.

Two further layers had come from reviews, not from incidents. An answer drawn
from a *Private* folder was marked and held back from other models, which took
about 670 lines of code and 1,900 lines of tests. And a level *On request* asked
the owner with a card before a model read an unmarked folder.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A new way to a model cannot judge differently.
- Text from a *Private* folder does not reach an untrusted reader later.
- Less to maintain.
- Agents of Crew and connected programs keep their access to unmarked folders.
- A hosted model gets no more than before.

## Options considered

No other options were recorded for the single set of rules and the binding. When
*On request* was dropped, the reading of unmarked folders was asked.

The scores were added later from the recorded arguments. 5 meets the driver
fully, 1 hardly.

| Driver \ Option | A | **As *Allow*:** every model reads them | B | **As *Private*:** only trusted connections read them |
|---|:-:|---|:-:|---|
| Agents and programs keep access | **★ 5** | Nothing closes for them | 1 | They never read *Private* |
| Hosted models get no more | 1 | They now read what was on request | **★ 5** | Nothing widens |
| **Total** | **★ 6** | | **★ 6** | |

**Ruled out:** reading them as *Deny*, which the owner had already turned down.

For the owner's own actions in the editor, judging every write by the reader who
caused it was also considered and turned down. No reason was recorded.

## Decision

One set of rules, the read point, judges every reader, and a conversation that
read a *Private* folder stays with readers that may read it.

One place cannot drift apart. Binding the whole conversation replaces marking
single answers. Unmarked folders read as *Allow*, so agents keep their access.

**Three rules.** Code refers to them by number.

1. Only a reader on a trusted connection reads a *Private* folder
   ([ADR-0138](0138-private-is-a-connection-flag.md)).
2. Nobody reads a *Deny* folder or a secret file
   ([ADR-0130](0130-the-gate-of-pias-access.md)).
3. A conversation that read *Private* asks the owner before it changes anything
   outside *Private*, or anything whose real place Drey cannot tell.

**Who is judged**

- The reader comes from the running request: its connection and the model it
  picked, never what the settings say at that moment. A request stays on the
  connection it was judged for and stops if the settings would send it elsewhere.
  A plugin window that calls a model with note tools by itself counts as not
  trusted.
- The Assistant on the Claude Code command line gets no tools of its own and runs
  in an empty folder.
- The history of a repository leaves out commits that touch only closed files.
- What is read from *Private* is recorded in the conversation before the text
  reaches the model. If the record cannot be written, the model gets no text.

**What a bound conversation may not do**

- A turn on a connection that is not trusted is refused before the model is
  called.
- It calls no web search, web page or foreign tool server, hands nothing to Crew
  or to Pia's memory, and no model writes its title.
- Every change outside *Private* folders is shown to the owner first, and every
  move is asked, whatever the settings for writing say. A plugin's tool that
  changes something without asking does not run. In Blender every run of code
  is asked, and so is a render saved outside *Private*. Writes with no
  conversation behind them, such as Pia's journal, are not covered.
- A file with a second name on disk (a hard link) counts as outside *Private*,
  because Drey cannot tell where a change to it lands. A move of such a file is
  always asked, bound or not. What Drey itself writes into a note's comments
  for a model without tools is asked too.
- A diagram in an answer is drawn where nothing can be loaded from the
  internet. A filter on its source was tried and dropped, because there are too
  many ways to write an address.
- The binding does not end. It stays when the folder is unmarked or the turn is
  deleted. While any folder is *Private*, saved chats are read as *Private* too,
  because they quote what was read.

**Changes**

- A change is judged like a read, where it would really land. A move out of a
  *Private* folder is always asked, bound or not. A folder that holds something
  closed to a model is not moved by it, and one that holds a *Private* folder is
  always asked.
- No note tool of Drey changes the workspace file that holds the marks. An
  agent's own shell is not stopped by this
  (Crew's decision 0139). A list *Never
  read* holds for writing and for both ends of a move too.
- The owner's own actions in the editor and the file tree are not judged. On
  his phone *Private* folders are open to him, and *Deny* folders and *Never
  read* files are not shown.

**When Drey cannot be sure**

- A workspace whose lists cannot be read whole is closed to every reader, and
  what Drey cannot read is never written over. A workspace out of reach stays
  closed with every folder it had. If this computer has never read its file,
  only the main folder is known and closed. If the computer cannot read its
  list of workspaces, every folder is closed to models in Drey until the file
  can be read again. Drey Service goes on with the lists it was sent last.
- A file outside the vaults is judged by every workspace that holds it, and the
  strict answer wins.
- A vault id that no workspace names is closed, once there are workspaces.
- A mark follows its folder when the folder is renamed, moved or copied in Drey,
  and a cloned repository takes no mark away.
- Drey Service, which runs Crew, compares its copy of the lists with the file
  before every start. When a session is picked up again, it is judged by the
  marks as they are then, and refused where a new start would be.
- An answer never depends on what stands in closed files. A search names the
  closed folders whether or not it found something in them.

## Consequences

- A new way to a model asks the read point instead of judging by itself.
- After the change, a hosted connection that is not trusted reads every folder
  that was *On request*. The owner protects a folder by marking it *Private* or
  *Deny*.
- A bound conversation cannot go on with an untrusted connection. Drey binds too
  much rather than too little: a private file name in a search result is enough,
  and so is any call on a repository that holds a *Private* folder.
- One misspelt entry closes a whole workspace.
- A folder renamed by another program leaves its mark behind at the old name.
- The paired phone is judged by the lists Drey sent last. A mark that arrives
  while Drey is closed counts there only after Drey has run again.
- What a conversation received before a folder was marked is still sent again.
  Only attached and quoted files are judged anew.
- Drey rewrites links in notes that are closed to the model that moves a note.
  The model learns nothing of them beyond how many could not be updated.
