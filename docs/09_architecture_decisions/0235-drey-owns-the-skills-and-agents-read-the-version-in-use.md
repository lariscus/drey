# 0235. Drey owns the skills, and agents read the version in use

| **Status** | Proposed |
|---|---|
| **Date** | 2027-01-01 |
| **Decided by** | The owner approved the concept and its pictures; the way was worked out while building |
| **Supersedes** | none. It adds the files beside a skill to the copy of [ADR-0181](0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md) |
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

Agents also use skills that are more than one text: a table, a template or a small program lies beside `SKILL.md`.

## Decision drivers

**Must**

- An agent reads only a text that the owner put into use, with exactly the files he could see.
- No agent gets a skill from a folder that is Private or closed now, also when it was marked after he agreed.
- Both hold while no Drey is open.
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

**Where private is judged**

8. At each read, on the source folder, as it is marked now: `judgeOutside` asks the lists of every workspace that holds the
   place, by its name and by where it really lies, and the strictest counts. The files beside it are judged one by one,
   and one that is not at its place any more stays out: a mark may cover the place it has now.
9. The reader is an agent, so Private is closed, whatever connection Pia has. Neither the text nor the line of such a skill is
   handed out, only its folder name and the reason.
10. If the lists the service holds do not match the file of the workspace any more, or a folder or a copy cannot be read,
    the skill is *not known* and stays out. The same holds while there is no workspace, for agents get skills from a workspace.
11. A missing source counts as missing: a text whose source he deleted is not used.

**What a plugin has to do with it**

12. A skill that is not given never stops a run. `forAgent` answers with a reason and does not throw, and the plugin puts
    that reason where the owner sees it.

## Consequences

- He writes a skill once. His press puts it into use for Pia and for every agent that has it, from their next start.
- A skill with files beside it that was put into use without them reads *changed since*, until he presses once.
- After a change of the marks by hand while Drey is closed, agents go without the skills of that workspace until Drey was open once.
- Drey sees a skill go away while it is open. If he moves one away while Drey is closed and puts a new file at the same place,
  that counts as an edit: the version in use stays in use, judged at that place, until he presses again or deletes the file.
- Crew can give up its own library: nothing of this decision depends on it.
- The skills of a plugin folder ([ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)) are for Pia. Agents do not get them from here.
- The service knows a path into Drey's data folder. It only reads there.
