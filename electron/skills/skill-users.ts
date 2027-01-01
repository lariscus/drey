import type { SkillUsers } from '../../shared/plugin-api/skills';

type Source = () => Promise<SkillUsers | null>;

/** Who has a skill besides Pia, as the running plugins say it (ADR-0235). */
export class SkillUsersRegistry {
  private readonly sources = new Set<Source>();

  /** `changed`: the list on screen is read again. */
  constructor(private readonly changed: () => void) {}

  register(source: Source): () => void {
    this.sources.add(source);
    this.changed();
    return () => {
      if (this.sources.delete(source)) {
        this.changed();
      }
    };
  }

  /** The names by the skill's folder, in small letters; null: nobody says who has one. */
  async all(): Promise<SkillUsers | null> {
    const said = (await Promise.all([...this.sources].map((source) => source().catch(() => null)))).filter((one) => one !== null);
    if (said.length === 0) {
      return null;
    }
    const users = new Map<string, readonly string[]>();
    said.flatMap((one) => Object.entries(one)).forEach(([folder, names]) => users.set(folder.toLowerCase(), [...(users.get(folder.toLowerCase()) ?? []), ...names]));
    return Object.fromEntries(users);
  }
}
