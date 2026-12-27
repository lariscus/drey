import type { FrontmatterViewContrib } from '../../../shared/plugin-api/renderer';
import { parseSkill } from '../../../shared/skills';
import type { I18nService } from '../i18n';
import { docKey } from '../services/open-doc';
import type { SkillsService } from './skills.service';

/** The line that decides when a skill is used, in place of its folded frontmatter; a click opens the frontmatter to change it. */
export function usedForView(skills: SkillsService, i18n: I18nService): FrontmatterViewContrib {
  return {
    matches: ({ slot, path, vaultId }) => slot === 'document' && path() !== null && skills.of(docKey(vaultId(), path()!))?.kind === 'skill',
    render: ({ path, frontmatter, expandRaw }) => {
      // CodeMirror measures without margins: the distance to the text is the outer element's padding.
      const outer = document.createElement('div');
      outer.className = 'skill-used-for-outer';
      const box = document.createElement('button');
      box.type = 'button';
      box.className = 'skill-used-for';
      box.title = i18n.t('skill_tab.used_for.change');
      const [label, line] = [document.createElement('span'), document.createElement('span')];
      label.className = 'skill-used-for-label';
      label.textContent = i18n.t('skill_tab.used_for');
      line.textContent = parseSkill(path ?? '', frontmatter).line || i18n.t('skill_tab.used_for.none');
      box.append(label, line);
      box.addEventListener('click', () => expandRaw());
      outer.append(box);
      return outer;
    },
  };
}
