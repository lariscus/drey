# Security

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub's private
vulnerability reporting: on this repository, open the **Security** tab and choose
**Report a vulnerability**.

Include the version or commit, the steps to reproduce, and what an attacker
gains. A proof of concept helps.

## Scope

Drey runs AI agents and shell commands with your user rights, so these are in
scope, among others:

- content in a vault (a note, a diagram, a model answer) that runs code or
  reaches files or the network from the app window;
- a model, tool server or agent reading or changing something that the folder
  lists, permissions or confirmations should have stopped;
- note content leaving the machine without a feature that was switched on;
- getting into the MCP server or the phone and tablet access without permission;
- problems in the update or build downloads.

Known by design: plugins are trusted code and are not sandboxed, and coding
agents that Crew starts can run commands as your user. The documented gaps are
in chapter 11 of the [architecture](docs/architecture/README.md). A report
that shows one of them is worse than described is welcome.

## Supported versions

Fixes are made on the newest version.
