import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el } from './dom';
import type { Session } from './session';

/** Without a picture: one plain sentence that says what is missing, and what can be done instead. */
export function emptyStage({ i18n, ui }: DreyPluginApi, session: Session, startSearch: () => void): HTMLElement {
  const { t } = i18n;
  const { projects, state, reading, unread, wanted, hasFailed, row } = session;
  const say = (text: string): HTMLElement => ui.state({ kind: 'empty', text });
  if (hasFailed) {
    return ui.state({ kind: 'failed', text: t('architecture.state.failed') });
  }
  if (projects?.length === 0) {
    return say(t('architecture.state.no_project'));
  }
  if (state?.head === null) {
    return say(t('architecture.unread.no_commit'));
  }
  if (state?.hasCode === false) {
    return say(t('architecture.unread.no_code'));
  }
  if (state === null || (reading !== null && state.read === null)) {
    return ui.state({ kind: 'loading', text: t('architecture.state.loading') });
  }
  if (state.read === null) {
    return say(unread === null ? t('architecture.bar.no_facts') : t(`architecture.unread.${unread}`));
  }
  if (row !== null && row.wrong.length > 0) {
    return el('div', 'architecture-faults', el('strong', '', t('architecture.state.wrong_file', { file: row.id })), el('ul', '', ...row.wrong.map((one) => el('li', '', one))));
  }
  const text = wanted === null ? 'architecture.state.no_functions' : wanted.kind === 'function' ? 'architecture.state.gone_function' : 'architecture.state.gone';
  return ui.state({ kind: 'empty', text: t(text), action: { label: t('architecture.bar.search'), run: startSearch } });
}
