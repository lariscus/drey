# 0178. Drey fetches the speech program and its voices from a list it ships, when the user presses Install

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner: the setup on one press, German and English side by side, own files stay possible; the rules for the download were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The plugin Voice reads answers aloud with Pocket TTS, a speech program that runs on the user's
computer. The program and a model with its voices are not part of Drey. The user had to know what
to look for, fetch four files from two websites and choose two places in the settings. The owner
found that too hard for anybody who does not already know what is needed.

If Drey fetches the files itself, it starts a program that it does not ship and that is not signed.
Until now it does so only with programs the user named, and with its own update
([ADR-0074](0074-github-releases-auto-update.md)). Nothing leaves the computer unasked, and the
window can neither reach the network nor start a program
([ADR-0001](0001-electron-process-split-contextbridge.md)).

## Decision drivers

**Must**

- Nothing is fetched without a press by the user.
- Only a program that somebody has checked is ever started, whatever a server, a redirect or the
  window says.

**Weighed**, most important first

- A user who knows nothing of the parts has a voice after one press.
- Drey stays small for those who never use it.
- What it adds to Drey is little and does one thing.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A fixed list:** Drey ships addresses with checksums and fetches the files on a press | B | **Shipped with Drey:** program and both languages in the installer | C | **Own files only:** the user fetches and chooses them |
|---|:-:|---|:-:|---|:-:|---|
| One press | **★ 5** | One press, then a wait for 235 MB | **★ 5** | Nothing to press | 1 | Four files from two websites |
| Small Drey | **★ 5** | A list | 1 | About 480 MB more for everybody, with every new installation | **★ 5** | Nothing |
| Little added | 3 | A download that can stop and go on, and its checks | 4 | Packaging and licences | **★ 5** | Nothing |
| **Total** | **★ 13** | | 10 | | 11 | |

## Decision

Recommended: A. A list that ships with Drey names every file. *Install* fetches the files of one
language, checks them and puts them in place.

*Small Drey* decided against B, *one press* against C.

1. The list is part of the program: for each file its address at a fixed version, its size and its
   SHA-256. Nothing else says what is loaded, and a new list comes only with a new Drey.
2. The main process alone fetches. The window names a language, never an address, a file or a place.
3. Only `https`, and only the hosts of the list, checked anew at each redirect. No cookie and no
   sign-in is sent, and the names of the program and of the language are the same for everybody. The
   requests take the network stack of Electron, and with it the proxy of the system, as the update
   does.
4. A file that grows beyond its size is ended. A file with another checksum is deleted. The archive
   is opened only after its checksum is right, one listed entry is taken from it, and no path of
   the archive is used.
5. No program is started before every file of the language is checked. The checksum of the program
   is checked again before its first start in each run of Drey.
6. A language is put together under another name and gets its own when it is complete. One language
   is loaded at a time, for all windows together, and a second Drey on the computer waits. What was
   loaded stays after a stop, and only a press goes on with it.
7. The files lie with the computer, not in the roaming profile. Removing a language deletes them,
   and so does uninstalling Drey.
8. Own files stay possible. Drey never writes, moves or deletes anything in their folders.
9. This is no general download service, and there is no interface for plugins. Another program Drey
   should fetch is another decision.

## Consequences

- On a press GitHub and Hugging Face see a request from the address of this computer, with nothing of
  the user in it.
- If a host moves its files or redirects to a host that is not on the list, *Install* fails until
  the next Drey, and the page says that the host does not give the file. Own files are the way out.
- The program is not signed. A virus scanner or a rule of a company can refuse it. The page then
  says that it could not be started.
- The checksum says that a file is the one that was listed, not that it is harmless. Whoever
  changes the list has to look at the new files.
- Somebody with the rights of the user can still exchange the program between the check and its
  start, as any other program of the user.
- Only Windows on an ordinary processor is on the list. Elsewhere *Install* is grey and own files
  work.
