/** The guide `templates` (ADR-0175): what a template is, where it lies and what is filled in. Prompt text. */
import { untrustedBlock } from '../../../shared/llm';
import type { PluginGuide, TemplateFolders } from '../../../shared/plugin-api';

const TEXT = `# Templates

A template is a Markdown file in the templates folder. The owner inserts its text into a note, from the / menu or with Ctrl+T. You read, write and delete it like any note.

- List the folder first: there may be a fitting template, and a subfolder is the group the picker shows.
- The name of the file is the name in the picker, so make it short and telling.
- {{date}}, {{time}}, {{datetime}} and {{title}} are filled in when it is inserted; {{title}} is the title of the note it goes into.
- Frontmatter at its start is not inserted.
- daily.md is the form of every new daily note, and entry.md the form of an entry in it, which may also use {{tags}} and {{content}}. Change them only when the owner speaks of them, and do not delete them.
- The prompts folder holds the owner's prompts and skills. These are no templates.`;

export function templatesGuide(folders: () => TemplateFolders): PluginGuide {
  return {
    id: 'templates',
    when: 'where templates lie, what is filled in when one is inserted',
    text: () => {
      const { dir, promptsDir } = folders();
      return `${TEXT}\n\nThe folders, in the project's main vault:\n${untrustedBlock('vault', 'Settings, Notes', `templates: ${dir}/\nprompts: ${promptsDir}/`)}`;
    },
  };
}
