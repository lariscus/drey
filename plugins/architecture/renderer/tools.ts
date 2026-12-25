import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { FunctionView } from './functions/function-view';
import { button, el } from './dom';
import type { Session } from './session';

/** Over the picture: which kind of picture it is, and what of it is drawn. */
export class Tools {
  readonly element = el('div', 'architecture-tools');

  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: Session,
    private readonly functions: FunctionView,
  ) {}

  draw(): void {
    const { t } = this.api.i18n;
    const { look } = this.session;
    const shown = look?.kind === 'function' ? this.functions.shown : null;
    const levels = el(
      'div',
      'seg',
      this.switchOf('system', { name: t('architecture.level.system'), isOn: false, why: t('architecture.level.not_drawn') }, () => undefined),
      this.switchOf('block', { name: t('architecture.level.block'), isOn: look?.kind === 'function', why: this.session.firstFunction === null ? t('architecture.level.no_function') : null }, () => void this.session.showFunction()),
      this.switchOf('component', { name: t('architecture.level.component'), isOn: false, why: t('architecture.level.not_drawn') }, () => undefined),
    );
    levels.setAttribute('role', 'group');
    levels.setAttribute('aria-label', t('architecture.level.label'));
    const right = el('div', 'architecture-switches');
    if (this.session.canGoBack) {
      const back = button('architecture-switch', () => void this.session.back(), this.api.ui.icon('arrow-left', 16), t('architecture.bar.back'));
      back.dataset['architectureKey'] = 'tool|back';
      right.append(back);
    }
    if (shown !== null) {
      const { pairs, way } = shown.picture;
      const why = way.length === 0 ? t('architecture.way_list.none') : null;
      right.append(
        this.switchOf('numbers', { name: t('architecture.tools.numbers'), isOn: shown.numbers && why === null, why }, () => this.functions.change({ numbers: !shown.numbers })),
        this.switchOf('all', { name: t('architecture.tools.all', { n: pairs.length }), isOn: shown.all || why !== null, why }, () => this.functions.change({ all: !shown.all })),
      );
    }
    this.element.replaceChildren(levels, right);
  }

  private switchOf(key: string, { name, isOn, why }: { readonly name: string; readonly isOn: boolean; readonly why: string | null }, onClick: () => void): HTMLElement {
    const node = button('architecture-switch', onClick, name);
    node.setAttribute('aria-pressed', String(isOn));
    node.dataset['architectureKey'] = `tool|${key}`;
    if (why !== null) {
      node.setAttribute('aria-disabled', 'true');
      node.title = why;
    }
    return node;
  }
}
