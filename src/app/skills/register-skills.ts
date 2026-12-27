import { effect, inject, untracked } from '@angular/core';
import { I18nService } from '../i18n';
import { FrontmatterViewRegistry } from '../plugin-host';
import { SkillsService } from './skills.service';
import { usedForView } from './used-for';

/** Shows the frontmatter of an open skill as *Used for*. Run once at the start. */
export function registerSkills(): void {
  const skills = inject(SkillsService);
  const views = inject(FrontmatterViewRegistry);
  const contrib = usedForView(skills, inject(I18nService));
  let off: (() => void) | null = null;
  // Registered anew whenever other tabs hold a skill, for the surfaces look a view up only then.
  effect(() => {
    skills.skillTabs();
    untracked(() => {
      off?.();
      off = views.register('core', contrib);
    });
  });
}
