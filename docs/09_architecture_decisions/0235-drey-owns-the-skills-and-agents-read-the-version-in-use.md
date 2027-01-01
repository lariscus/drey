# 0235. Drey owns the skills, and agents read the version in use

| **Status** | Proposed |
|---|---|
| **Date** | 2027-01-01 |
| **Decided by** | The owner approved the concept and its pictures; the way was worked out while building |
| **Supersedes** | none. It adds the files beside a skill to the copy of [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md), and two more places to what [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) says of a plugin folder |
| **Superseded by** | none |

## Context

A skill is a text of the owner that says once how a kind of work is done. Pia reads the skills that he put into use
([ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)). The agents of a plugin need the same
kind of text, and the same rule often counts for both. With two lists he writes a text twice, and has to know which
of the two places reaches whom.

An agent is not Pia. It runs in Drey Service, often while no Drey is open
([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)), and it works for hours with nobody watching. What it
reads goes to a model that usually is not on this computer. So two things matter more than comfort: a private text does not
get out, and no text steers an agent that the owner has not agreed to.

Some skills are written by others. They lie on GitHub, or a plugin brings them with its own version. Such a text comes from
the internet and can change at any time, and it steers a model that may change files.

Agents also use skills that are more than one text: a table, a template or a small program lies beside `SKILL.md`.

## Decision drivers

**Must**

- An agent reads only a text that the owner put into use, with exactly the files he could see.
- No agent gets a skill from a folder that is Private or closed now, also when it was marked after he agreed.
- Both hold while no Drey is open.
- Of a text from GitHub no byte reaches Pia or an agent before the owner saw it and agreed, and what he saw is what counts.
- A run that lacks a skill starts all the same, and the owner sees what was missing.

**Weighed**

- One place to write and change a skill.
- Little new code, and one rule for what is private.
- Little delay when he changes something.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The service reads Drey's copies** and judges itself | B | **Drey pushes the texts** to the service | C | **A plugin keeps copies** of its own | D | **The agent reads the file** in the project |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| One place | **★ 5** | The same copy for Pia and the agents | 4 | A second store in the service | 2 | Two stores to compare | **★ 5** | The file alone |
| Little code, one rule | 4 | A reader; the rule is the one that judges files from outside | 3 | A store, a push and its failures | 2 | A store, a comparison, a press for each | **★ 5** | Nothing |
| Little delay | **★ 5** | Each start reads anew | 3 | Only after the next push | 2 | Only after the next comparison | **★ 5** | At once |
| **Total** | 14 | | 10 | | 6 | | **★ 15** | |

The total does not decide. D fails the first *must*: whatever writes into the folder would steer the agent. B and C fail the
second: what was handed over stays there when the folder is marked Private while no Drey is open.

## Decision

Drey owns the skills. A plugin reads them and says who uses them; it does not keep a copy.

**What is in use**

1. The press takes the files beside `SKILL.md` along: text files up to 1 MB. Left out are hidden names, links, comments of
   the editor, and what the vault tools never read, such as keys. The line above the text names the files, and each
   opens, before he presses. A file that is no text, too large, a hard link or closed to every model stands there too, grey, with
   the reason. If a file changed since he looked, nothing goes into use.
2. A file that is changed, added or deleted makes the skill *changed since*, like its text.
3. Pia gets the text alone. Agents get the files too, from the same copy.

**How a plugin reads it**

4. `ctx.skills` in Drey and `skills` in the context of a service part have the same two reads, `forAgents()` for a list and
   `forAgent(folder, workspace)` for one skill with its files. One class answers both (`SkillsForAgents`), so a profile
   in Drey and a run in the service never disagree.
5. Drey sends the service, with each workspace, where its prompts folder and its copies lie. The service reads the
   copies itself at each request.
6. A skill is named by its folder. An agent gets the skills of the project it works in, and after them those of the notes folder. The
   text of one project does not reach the agent of another.
7. `ctx.skills.registerUsers` is how a plugin says who has a skill. The column *Agents* in the settings exists while one does, also
   while Pia is switched off.

**Skills of others**

8. A source on GitHub and a skill that a plugin of Drey brings are treated as a plugin folder of [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) is: Drey shows every
   text and every file, one press agrees to all of it, and the exact copy of that is the only thing a model gets. All three
   stand in one file, with one page to agree and one for the changes.
9. A reading of a repository is fixed to one commit. Drey keeps what it showed in memory, and the press takes that and fetches nothing. So a
   repository that changes between the page and the press changes nothing. No file of it is written to the disk as a file,
   so no path in it can leave a folder; a path that is unsafe or equal to another one but for its case leaves its skill out all the same.
   Agents read the names too. So the page shows the folder of each skill, and a folder or file whose name holds signs no view shows stays out.
10. What does not count, such as a link, a picture or a file over 1 MB, is named on the page. Outside a skill a link is named when it may stand for one: a `SKILL.md`, or a name like a folder's.
11. Drey asks GitHub when he adds a source, and, for the sources he has, when he opens his skills. A source at a version tag follows
    the tags, any other follows its branch. The version he agreed to counts until he agreed to the next one.
12. A skill that a plugin brings is part of that plugin for its agents, like its code: they have it at once, in the version of the
    plugin that is installed. For Pia the press above is needed. When the plugin is off, neither gets it.
13. Of two skills with one name agents get the owner's, then the one a plugin brings, then the one he agreed to. One of his own does not let
    another through while it is a draft, private, in another project, or in use in a folder that cannot be reached.

**Where private is judged**

14. At each read, on the source folder, as it is marked now: `judgeOutside` asks the lists of every workspace that holds the
   place, by its name and by where it really lies, and the strictest counts. The files beside it are judged one by one,
   and one that is not at its place any more stays out: a mark may cover the place it has now.
15. The reader is an agent, so Private is closed, whatever connection Pia has. Neither the text nor the line of such a skill is
   handed out, only its folder name and the reason.
16. If the lists the service holds do not match the file of the workspace any more, or a folder or a copy cannot be read,
    the skill is *not known* and stays out. The same holds while there is no workspace, for agents get skills from a workspace.
17. A missing source counts as missing: a text whose source he deleted is not used.
18. A plugin folder is judged in the same way, at the place it was agreed to from. What comes from GitHub or with a plugin lies in no folder
    of his, so there is nothing to judge.

**What a plugin has to do with it**

19. A skill that is not given never stops a run. `forAgent` answers with a reason and does not throw, and the plugin puts
    that reason where the owner sees it.

## Consequences

- He writes a skill once. His press puts it into use for Pia and for every agent that has it, from their next start.
- A skill with files beside it that was put into use without them reads *changed since*, until he presses once.
- After a change of the marks by hand while Drey is closed, agents go without the skills of that workspace until Drey was open once.
- Drey sees a skill go away while it is open. If he moves one away while Drey is closed and puts a new file at the same place,
  that counts as an edit: the version in use stays in use, judged at that place, until he presses again or deletes the file.
- Crew needs no library of its own, no upload and no copies of the skills it brings.
- The skills of a plugin folder he agreed to reach the agents too, with the files beside them. A folder with such files that was agreed to
  without them reads as changed, until he agrees once.
- A skill longer than Pia can read at once stays off for her and reaches the agents all the same.
- Opening the settings of Pia asks GitHub, once he has a source there. GitHub answers 60 such questions an hour without a sign-in, so Drey asks at most
  once in five minutes for each source.
- Drey reads public repositories only.
- The service knows a path into Drey's data folder. It only reads there.
