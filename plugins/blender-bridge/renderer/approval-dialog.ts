// i18n: catalog
/**
 * The question before Python runs in Blender (board open point 6): the code that runs, for `blender_run_script` with
 * the script's path. Characters that make code look like other code are written out.
 * Escape and closing the dialog both answer *Deny*.
 */
import type { ApprovalAnswer } from '../shared/approvals';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { visibleLine, visibleText } from '../../../shared/visible-text';
import type { ApprovalRequest } from '../shared/ipc';
import { el, textButton, type Bridge } from './dom';
import type { Translate } from './i18n';

async function codeBlock(api: DreyPluginApi, code: string): Promise<HTMLElement> {
  const pre = el('pre', 'bb-code');
  pre.tabIndex = 0;
  pre.textContent = code;
  const spans = await api.ui.highlightCode(code, 'python').catch(() => null);
  if (spans !== null) {
    pre.replaceChildren(
      ...spans.map((span) => {
        const node = el('span', span.className === '' ? undefined : span.className);
        node.textContent = span.text;
        return node;
      }),
    );
  }
  return pre;
}

/** Shows each approval question; the returned function stops that and closes the open ones as denied. */
export function registerApprovals(api: DreyPluginApi, t: Translate, bridge: Bridge): () => void {
  const open = new Map<string, Shown>();
  const offs = [
    bridge.on('approval', (request) => void open.set(request.id, showApproval(api, t, bridge, request, () => open.delete(request.id)))),
    bridge.on('withdrawn', ({ id }) => open.get(id)?.withdraw()),
  ];
  return () => {
    offs.forEach((off) => off());
    [...open.values()].forEach(({ deny }) => deny());
  };
}

/** One open question. */
interface Shown {
  deny(): void;
  /** Its turn was stopped: it closes, and nobody waits for an answer. */
  withdraw(): void;
}

function showApproval(api: DreyPluginApi, t: Translate, bridge: Bridge, request: ApprovalRequest, done: () => void): Shown {
  const execute = request.kind === 'execute';
  let answered = false;
  let close: () => void = () => undefined;

  const end = (value: ApprovalAnswer | null): void => {
    if (answered) {
      return;
    }
    answered = true;
    document.removeEventListener('keydown', onKey, true);
    if (value !== null) {
      void bridge.call('approvalAnswer', { id: request.id, answer: value }).catch(() => undefined);
    }
    close();
    done();
  };
  const answer = (value: ApprovalAnswer): void => end(value);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      answer('deny');
    }
  };

  close = api.ui.showModal((box) => {
    box.classList.add('bb-approval');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const title = el('h2', 'bb-approval-title', t(execute ? 'blender_bridge.approval.execute_title' : 'blender_bridge.approval.script_title'));
    box.setAttribute('aria-label', title.textContent ?? '');
    // ADR-0141 rule 3: asked because the conversation read Private — the host's tag beside the title.
    if (request.privateRead === true) {
      title.append(el('span', 'private-tag', t('blender_bridge.approval.private_tag')));
    }
    const message = el(
      'p',
      'bb-approval-message',
      execute
        ? t('blender_bridge.approval.execute_message', { version: request.blender, address: request.address })
        : t('blender_bridge.approval.script_message', { path: visibleLine(request.subject), version: request.blender }),
    );
    box.append(title, message);
    if (request.foreign !== undefined) {
      box.append(el('p', 'bb-approval-message', t('blender_bridge.approval.foreign_read', { sources: visibleLine(request.foreign.join(', ')) })));
    }
    const holder = el('div', 'bb-code-holder');
    box.append(holder);
    void codeBlock(api, visibleText(request.code)).then((block) => holder.append(block));
    const actions = el('div', 'bb-approval-actions');
    const deny = textButton(api, t('blender_bridge.approval.deny'), ['btn', 'quiet'], null, () => answer('deny'));
    const primary = textButton(api, t(execute ? 'blender_bridge.approval.once' : 'blender_bridge.approval.run'), ['btn', 'primary'], null, () => answer('once'));
    actions.append(deny);
    if (execute && request.privateRead !== true && request.foreign === undefined) {
      actions.append(textButton(api, t('blender_bridge.approval.always'), ['btn'], null, () => answer('always')));
    }
    actions.append(primary);
    box.append(actions);
    document.addEventListener('keydown', onKey, true);
    queueMicrotask(() => primary.focus());
  }, { onClose: () => answer('deny') }); // closed without a button is a denial too
  return { deny: () => answer('deny'), withdraw: () => end(null) };
}
