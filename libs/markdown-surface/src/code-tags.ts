import { Tag, tags as t } from '@lezer/highlight';

/**
 * Highlight tags the standard set has no word for (req-976). A grammar that can tell
 * these roles apart emits them -- today only the C# tokenizer (`csharp-language.ts`); each is a child of
 * the tag a plain grammar would use, so a surface that does not style it falls back to that parent's
 * colour. `editor-theme.ts` maps them to the code palette's tokens.
 *
 * Singletons: a tag is compared by identity, so every importer must see this one module.
 */
export const codeTags = {
  /** `ILoanStore`: an interface name. */
  interface: Tag.define(t.typeName),
  /** `_store`, a field of the class. */
  field: Tag.define(t.propertyName),
  /** `clock` in a parameter list and the body that reads it. */
  parameter: Tag.define(t.variableName),
  /** `[Service]`: the name of an attribute. */
  attribute: Tag.define(t.annotation),
} as const;
