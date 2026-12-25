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
    const inside = shown?.inside ?? null;
    const { chosen } = shown ?? {};
    const canGoIn = inside !== null || (chosen?.kind === 'block' && shown!.picture.blocks.some(({ name, at }) => name === chosen.name && at !== null));
    const levels = el(
      'div',
      'seg',
      this.switchOf('system', { name: t('architecture.level.system'), isOn: look?.kind === 'system', why: this.session.hasSystem ? null : t('architecture.level.no_system') }, () => void this.session.show({ kind: 'system' })),
      this.switchOf('block', { name: t('architecture.level.block'), isOn: look?.kind === 'function' && inside === null, why: this.session.firstFunction === null ? t('architecture.level.no_function') : null }, () => {
        this.functions.goOut();
        void this.session.showFunction();
      }),
      this.switchOf('component', { name: t('architecture.level.component'), isOn: inside !== null, why: canGoIn ? null : t('architecture.level.no_component') }, () => this.functions.goInside()),
    );
    levels.setAttribute('role', 'group');
    levels.setAttribute('aria-label', t('architecture.level.label'));
    const right = el('div', 'architecture-switches');
    if (this.session.canGoBack) {
      const back = button('architecture-switch', () => void this.session.back(), this.api.ui.icon('arrow-left', 16), t('architecture.bar.back'));
      back.dataset['architectureKey'] = 'tool|back';
      right.append(back);
    }
    if (shown !== null && inside === null) {
      const { pairs, way, sideWays } = shown.picture;
      const why = way.length === 0 ? t('architecture.way_list.none') : null;
      right.append(
        this.switchOf('numbers', { name: t('architecture.tools.numbers'), isOn: shown.numbers && why === null, why }, () => this.functions.change({ numbers: !shown.numbers })),
        ...(sideWays.length === 0 ? [] : [this.switchOf('sides', { name: t('architecture.tools.sides'), isOn: shown.sides || shown.all, why: shown.all ? t('architecture.tools.sides_all') : null }, () => this.functions.change({ sides: !shown.sides }))]),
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
