/** What names or describes a tool that works in a terminal: no model is offered one (ADR-0122). */
export const TERMINAL_NAME = /(^|_)(terminals?|shells?|pty|exec|spawn|commands?|bash|powershell|pwsh|cmd|console)(_|$)/i;
export const TERMINAL_TEXT = /\b(terminals?|shell|powershell|pty|command line)\b/i;
