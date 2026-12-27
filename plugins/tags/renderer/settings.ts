// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { resolveTagStyle, tagChipColors } from '../../../shared/tag-style.js';
import type { ApplyResult, NoteOp, NotePatch, NoteRef } from '../../../shared/note-changes/file-changes';
import { normalizeTagName, renameTagInContent } from '../shared/rename.js';
import { applyConfirmed, notesOf, previewInTabs, skippedNotice, unsavedTabs, withoutNotes } from '../../../shared/note-changes/open-tab-changes';
import { mountPrefixCards } from './prefix-settings.js';
import { el } from './el';
import { foldText } from '../../../shared/section-search/fold.js';

/**
 * Settings → Tags: the tag list with rename / merge (milestone 53), then
 * the Tag roles and Prefix colors cards (`prefix-settings.ts`, milestone
 * 33 and req-595). The list merges every vault's
 * vocabulary (from the plugin backend); the colors come from the same
 * `shared/tag-style.ts` every other tag surface uses. "Rename…" opens a modal over the same
 * preview and apply the Search panel's vault replace uses (a note with
 * unsaved text is changed in its tab, every other file is checked against
 * the text it was computed from, one bundled per-file-diff confirmation,
 * nested `#tag/…` descendants along by default, duplicates a merge would
 * create are dropped). Saves immediately (ADR-0044 rule 3).
 */

/** `tag-list` reply (defensively re-shaped). */
interface TagListReply {
  vaults: Array<{ id: string; name: string; active?: boolean }>;
  tags: Record<string, Array<{ tag: string; count: number }>>;
  /** What could not be read, by name: its tags are missing. */
  unread?: string[];
}

/** One merged vocabulary row: total count plus the per-vault counts. */
interface TagRow {
  tag: string;
  count: number;
  perVault: Map<string, number>;
}

export function registerTagsSettingsPage(api: DreyPluginApi): void {
  void api.ui.registerSettingsPage({
    id: 'tags',
    label: api.i18n.t('tags.settings.label'),
    hint: api.i18n.t('tags.settings.hint'),
    description: api.i18n.t('tags.settings.description'),
    sections: [
      { id: 'rename', label: api.i18n.t('tags.settings.section.rename') },
      { id: 'roles', label: api.i18n.t('tags.settings.section.roles') },
      { id: 'colors', label: api.i18n.t('tags.settings.section.colors') },
    ],
    mount(body: HTMLElement): () => void {
      body.classList.add('tags-settings');
      const disposers: Array<() => void> = [];
      // Re-colour the tag list whenever a role or prefix changes.
      const prefixCards = mountPrefixCards(api, () => renderTags());

      // ---- Tag list: rename / merge (milestone 53) --------------------------

      let tagRows: TagRow[] = [];
      let vaults: TagListReply['vaults'] = [];
      let filter = '';
      // False until the list is read (the backend waits for the index): no rows means nothing before that.
      let loaded = false;
      // The list could not be read: that is said, never "no tags".
      let failed = false;
      let unread: readonly string[] = [];

      const filterField = el('input', 'tags-settings-filter') as HTMLInputElement;
      filterField.type = 'text';
      filterField.setAttribute('aria-label', api.i18n.t('tags.settings.filter'));
      filterField.placeholder = api.i18n.t('tags.settings.filter');
      const tagList = el('div', 'list tags-settings-tags');
      const tagStatus = el('p', 'field-hint');
      tagStatus.setAttribute('role', 'status');

      const chip = (tag: string, color: string): HTMLElement => {
        const node = el('span', 'tags-settings-chip', `#${tag}`);
        const { fg, bg } = tagChipColors(color);
        node.style.color = fg;
        node.style.backgroundColor = bg;
        return node;
      };

      const renderTags = (): void => {
        tagList.textContent = '';
        const needle = foldText(filter.trim());
        const visible = tagRows.filter((row) => needle === '' || foldText(row.tag).includes(needle));
        for (const row of visible) {
          const line = el('div', 'tags-settings-tag-row');
          const styles = prefixCards.styles();
          line.appendChild(chip(row.tag, resolveTagStyle(row.tag, styles.prefixes, styles.roles).color));
          const name = el('span', 'mono', row.tag.replace(/^#/, ''));
          name.classList.add('name');
          line.appendChild(name);
          const badge = el('span', 'badge', `${row.count}`);
          badge.title = api.i18n.t('tags.settings.count_title');
          line.appendChild(badge);
          const rename = el('button', 'link', api.i18n.t('tags.settings.rename_open')) as HTMLButtonElement;
          rename.type = 'button';
          rename.addEventListener('click', () => {
            openRename(row);
          });
          line.appendChild(rename);
          tagList.appendChild(line);
        }
        const empty = (text: string): void => {
          tagList.appendChild(el('p', 'empty', text));
        };
        if (!loaded) {
          empty(api.i18n.t('tags.settings.indexing'));
        } else if (failed) {
          empty(api.i18n.t('tags.settings.load_failed'));
          const retry = el('button', 'link', api.i18n.t('tags.settings.retry')) as HTMLButtonElement;
          retry.type = 'button';
          retry.addEventListener('click', () => {
            loaded = false;
            renderTags();
            void loadTags();
          });
          tagList.appendChild(retry);
        } else if (visible.length === 0) {
          empty(api.i18n.t(tagRows.length === 0 ? 'tags.settings.empty' : 'tags.settings.no_match'));
        }
      };

      const loadTags = async (): Promise<void> => {
        try {
          const reply = (await api.backend.invoke('tag-list', {})) as TagListReply;
          vaults = Array.isArray(reply?.vaults)
            ? reply.vaults.filter((v) => typeof v?.id === 'string' && typeof v?.name === 'string')
            : [];
          const merged = new Map<string, TagRow>();
          for (const [vaultId, entries] of Object.entries(reply?.tags ?? {})) {
            if (!Array.isArray(entries)) {
              continue;
            }
            for (const entry of entries) {
              if (typeof entry?.tag !== 'string' || typeof entry.count !== 'number') {
                continue;
              }
              let row = merged.get(entry.tag);
              if (row === undefined) {
                row = { tag: entry.tag, count: 0, perVault: new Map() };
                merged.set(entry.tag, row);
              }
              row.count += entry.count;
              row.perVault.set(vaultId, entry.count);
            }
          }
          unread = reply?.unread ?? [];
          failed = false;
          tagRows = [...merged.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
        } catch {
          tagRows = [];
          failed = true;
        }
        loaded = true;
        renderTags();
      };

      const openRename = (row: TagRow): void => {
        let close = (): void => {};
        close = api.ui.showModal((box) => {
          box.classList.add('tag-search-modal', 'tags-rename-modal');
          const title = el('h3', 'tag-search-modal-title', api.i18n.t('tags.settings.rename_title', { tag: row.tag }));
          box.appendChild(title);
          const hint = el('p', 'tag-search-modal-hint', api.i18n.t('tags.settings.rename_hint'));
          box.appendChild(hint);
          const missed = el('p', 'tag-search-modal-hint');
          const showMissed = (places: readonly string[]): void => {
            missed.textContent = places.length === 0 ? '' : api.i18n.t('tags.settings.rename_unread', { vaults: places.join(', ') });
            missed.hidden = places.length === 0;
          };
          showMissed(unread);
          box.appendChild(missed);

          const nameField = el('div', 'tags-rename-field');
          const nameLabel = el('span', 'tags-rename-label', api.i18n.t('tags.settings.new_name'));
          const nameInput = el('input', 'tags-settings-rename-input') as HTMLInputElement;
          nameInput.type = 'text';
          nameInput.value = row.tag;
          nameInput.setAttribute('aria-label', api.i18n.t('tags.settings.new_name_label'));
          nameField.append(nameLabel, nameInput);
          box.appendChild(nameField);

          // The descendants switch only exists when there are descendants.
          const hasDescendants = tagRows.some((r) => r.tag.startsWith(`${row.tag}/`));
          let includeDescendants = true;
          if (hasDescendants) {
            const switchRow = el('label', 'tags-rename-switch');
            const nested = el('input') as HTMLInputElement;
            nested.type = 'checkbox';
            nested.checked = true;
            const labels = el('span');
            const label = el('span', 'tags-rename-label', api.i18n.t('tags.settings.nested'));
            const sub = el('span', 'tags-rename-sub', api.i18n.t('tags.settings.nested_hint', { tag: row.tag }));
            labels.append(label, sub);
            nested.addEventListener('change', () => {
              includeDescendants = nested.checked;
            });
            switchRow.append(nested, labels);
            box.appendChild(switchRow);
          }

          // One checkbox per vault that carries the tag (two or more only).
          const carrying = vaults
            .map((v) => ({ vault: v, count: row.perVault.get(v.id) ?? 0 }))
            .filter((entry) => entry.count > 0);
          const checked = new Set(carrying.map((entry) => entry.vault.id));
          if (carrying.length > 1) {
            const vaultBox = el('div', 'tags-rename-vaults');
            for (const entry of carrying) {
              const label = el('label', 'tags-rename-check');
              const box0 = el('input') as HTMLInputElement;
              box0.type = 'checkbox';
              box0.checked = true;
              box0.addEventListener('change', () => {
                if (box0.checked) {
                  checked.add(entry.vault.id);
                } else {
                  checked.delete(entry.vault.id);
                }
              });
              label.append(box0, document.createTextNode(` ${entry.vault.name} · ${entry.count}×`));
              vaultBox.appendChild(label);
            }
            box.appendChild(vaultBox);
          }

          const error = el('p', 'tag-search-modal-hint');
          const results = el('div', 'tags-rename-results');
          const actions = el('div', 'tag-search-modal-actions');
          const cancel = el('button', 'ghost', api.i18n.t('tags.settings.cancel')) as HTMLButtonElement;
          cancel.type = 'button';
          cancel.addEventListener('click', () => {
            close();
          });
          const preview = el('button', 'primary', api.i18n.t('tags.settings.preview')) as HTMLButtonElement;
          preview.type = 'button';
          const apply = el('button', 'primary', api.i18n.t('tags.settings.rename')) as HTMLButtonElement;
          apply.type = 'button';
          apply.style.display = 'none';

          const runPreview = (): void => {
            void (async () => {
              error.textContent = '';
              preview.disabled = true;
              const request = { from: row.tag, to: nameInput.value, includeDescendants, vaults: [...checked] };
              const to = normalizeTagName(nameInput.value) ?? '';
              const patch: NotePatch = (content) => renameTagInContent(content, row.tag, to, request.includeDescendants);
              try {
                const tabs = await unsavedTabs(api, (vaultId) => checked.has(vaultId));
                const reply = (await api.backend.invoke('rename-preview', {
                  ...request,
                  exclude: notesOf(tabs),
                })) as { ok?: boolean; error?: string; merged?: boolean; ops?: NoteOp[]; unread?: string[]; ignored?: NoteRef[] };
                if (reply?.ok !== true) {
                  error.textContent = reply?.error ?? api.i18n.t('tags.settings.preview_failed');
                  preview.disabled = false;
                  return;
                }
                showMissed(reply.unread ?? []);
                const tabOps = previewInTabs(withoutNotes(tabs, reply.ignored ?? []), patch);
                const ops = [...tabOps, ...(Array.isArray(reply.ops) ? reply.ops : [])];
                if (ops.length === 0) {
                  error.textContent = api.i18n.t('tags.settings.nothing');
                  preview.disabled = false;
                  return;
                }
                const occurrences = ops.reduce((n, op) => n + op.occurrences, 0);
                const target = tagRows.find((r) => r.tag === to);
                const merged = reply.merged === true || tabOps.some((op) => target?.perVault.has(op.vaultId));
                if (merged) {
                  title.textContent = api.i18n.t('tags.settings.merge_title', { from: row.tag, to: normalizeTagName(nameInput.value) ?? nameInput.value });
                  hint.textContent = api.i18n.t('tags.settings.merge_hint');
                }
                for (const op of ops) {
                  const details = el('details', 'tag-search-modal-file');
                  const summary = el('summary', 'tag-search-modal-file-head');
                  summary.appendChild(el('span', 'tag-search-modal-path', op.path));
                  const vaultName = vaults.find((v) => v.id === op.vaultId)?.name ?? op.vaultId;
                  if (carrying.length > 1) {
                    summary.appendChild(el('span', 'tag-search-modal-vault', vaultName));
                  }
                  summary.appendChild(el('span', 'tag-search-modal-count', `${op.occurrences} ×`));
                  details.appendChild(summary);
                  const diff = el('div', 'tag-search-modal-diff');
                  for (const line of op.diff) {
                    if (line.type === 'context') {
                      continue;
                    }
                    diff.appendChild(
                      el(
                        'span',
                        line.type === 'add' ? 'tag-search-diff-add' : 'tag-search-diff-del',
                        `${line.type === 'add' ? '+' : '−'} ${line.text}`,
                      ),
                    );
                  }
                  if (diff.childElementCount === 0) {
                    diff.appendChild(el('span', 'tag-search-modal-empty', api.i18n.t('tags.settings.no_line_changes')));
                  }
                  details.appendChild(diff);
                  results.appendChild(details);
                }
                apply.textContent = api.i18n.t(merged ? 'tags.settings.apply_merge' : 'tags.settings.apply_rename', { occurrences, files: ops.length });
                apply.style.display = '';
                apply.addEventListener('click', () => {
                  void (async () => {
                    apply.disabled = true;
                    try {
                      const result = await applyConfirmed(
                        api.documents,
                        ops,
                        patch,
                        (files) => api.backend.invoke('rename-apply', { ...request, files }) as Promise<ApplyResult>,
                      );
                      if (result.error !== undefined) {
                        error.textContent = result.error;
                        apply.disabled = false;
                        return;
                      }
                      const { applied } = result;
                      const left = !request.includeDescendants || result.skipped.length > 0 || (result.unsaved?.length ?? 0) > 0 || carrying.length > checked.size;
                      prefixCards.followRename(row.tag, to, left);
                      const occurrencesDone = applied.reduce((n, op) => n + op.occurrences, 0);
                      tagStatus.textContent = api.i18n.t('tags.settings.renamed', { from: row.tag, to, files: applied.length, occurrences: occurrencesDone });
                      const skipped = skippedNotice(api, result);
                      if (skipped !== null) {
                        tagStatus.append(' ', skipped);
                      }
                      close();
                      void loadTags();
                    } catch (e) {
                      error.textContent = e instanceof Error ? e.message : String(e);
                      apply.disabled = false;
                    }
                  })();
                });
                nameInput.disabled = true;
                preview.style.display = 'none';
              } catch (e) {
                error.textContent = e instanceof Error ? e.message : String(e);
                preview.disabled = false;
              }
            })();
          };
          preview.addEventListener('click', () => {
            const to = normalizeTagName(nameInput.value);
            if (to === null) {
              error.textContent = api.i18n.t('tags.settings.invalid_name');
              return;
            }
            if (to === row.tag) {
              error.textContent = api.i18n.t('tags.settings.same_name');
              return;
            }
            runPreview();
          });
          nameInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              preview.click();
            }
          });
          actions.append(cancel, preview, apply);
          box.append(error, results, actions);
          nameInput.focus();
          nameInput.select();
        });
      };

      const onFilterInput = (): void => {
        filter = filterField.value;
        renderTags();
      };
      filterField.addEventListener('input', onFilterInput);
      disposers.push(() => filterField.removeEventListener('input', onFilterInput));

      // Named exceptions to the builder: the tag list and the prefix
      // editors are free content, placed in a card each.
      const renameCard = api.ui.settings.card({
        title: api.i18n.t('tags.settings.section.rename'),
        section: 'rename',
      });
      const tagsBlock = el('div');
      tagsBlock.append(filterField, tagList, tagStatus);
      renameCard.block(tagsBlock);
      body.append(renameCard.element, prefixCards.roles, prefixCards.colors);
      disposers.push(() => {
        renameCard.element.remove();
        prefixCards.dispose();
      });

      renderTags();
      void loadTags();

      return () => {
        for (const dispose of disposers) {
          dispose();
        }
      };
    },
  });
}
