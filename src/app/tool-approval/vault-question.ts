/**
 * The question of Drey's own vault tools in the owner's words: *Delete pond.md?*, where it lies, what he should
 * know before. Every value is shown whole and as the tool will use it, unprintable characters written out. A call
 * with an argument this file has no words for gets null: the dialog then shows its arguments as they are.
 */
import type { ToolApprovalRequest } from '../../../shared/ipc-api';
import type { MessageKey } from '../../../shared/i18n';
import { visibleLine, visibleText } from '../../../shared/visible-text';
import type { I18nService } from '../i18n';

export interface PlainQuestion {
  readonly title: string;
  /** Where it lies and what else he should know, one line each. */
  readonly lines: readonly string[];
  /** The words that would be written. */
  readonly text?: string;
  /** The button that agrees. */
  readonly confirm: string;
}

interface Sentence {
  readonly title: MessageKey;
  readonly confirm: MessageKey;
  /** The argument that names the file. */
  readonly file: 'path' | 'from';
  /** The other arguments this sentence says or may leave out; the vault is always one of them. */
  readonly says: readonly string[];
}

const comment = (title: MessageKey, confirm: MessageKey, ...says: string[]): Sentence => ({ title, confirm, file: 'path', says: ['thread', 'document', ...says] });

const SENTENCES: Readonly<Record<string, Sentence>> = {
  vault_delete: { title: 'confirm.vault.delete_title', confirm: 'confirm.vault.delete', file: 'path', says: ['unsaved_changes', 'changed'] },
  vault_move: { title: 'confirm.vault.move_title', confirm: 'confirm.vault.move', file: 'from', says: ['to', 'private'] },
  vault_comment_add: comment('confirm.vault.comment_title', 'confirm.vault.comment', 'quote', 'text'),
  vault_comment_reply: comment('confirm.vault.reply_title', 'confirm.vault.reply', 'text'),
  vault_comment_resolve: comment('confirm.vault.resolve_title', 'confirm.vault.resolve', 'reopen'),
};

const REOPEN: Sentence = comment('confirm.vault.reopen_title', 'confirm.vault.reopen', 'reopen');

/** Every argument has words here and is what the words take it for. */
function sayable(sentence: Sentence, args: Readonly<Record<string, unknown>>): boolean {
  return (
    typeof args[sentence.file] === 'string' &&
    Object.entries(args).every(([key, value]) => (key === sentence.file || key === 'vault' || sentence.says.includes(key)) && typeof value === (key === 'reopen' ? 'boolean' : 'string'))
  );
}

/** The folder of the file, behind the vault's name unless it is the one open folder. A document that is no note stands under its whole name. */
function place(args: Readonly<Record<string, string>>, file: string, onlyVault: string | null): string {
  const vault = args['vault'] === onlyVault ? '' : (args['vault'] ?? '');
  const folder = args['document'] === undefined ? file.slice(0, Math.max(0, file.lastIndexOf('/'))) : file;
  return [vault, folder].filter((part) => part !== '').join('/');
}

function notes(i18n: I18nService, request: ToolApprovalRequest, args: Readonly<Record<string, string>>): string[] {
  const { program } = request;
  return [
    ...(args['to'] === undefined ? [] : [i18n.t('confirm.vault.move_to', { path: args['to'] })]),
    ...(args['private'] === undefined ? [] : [i18n.t('confirm.vault.private_inside', { folders: args['private'] })]),
    ...(args['unsaved_changes'] === undefined ? [] : [i18n.t('confirm.vault.unsaved')]),
    ...(args['changed'] === undefined ? [] : [i18n.t('confirm.vault.changed')]),
    ...(program === undefined ? [] : [i18n.t('confirm.vault.asked_by', { program: program ?? i18n.t('confirm.program_unnamed') })]),
  ];
}

/** `onlyVault`: the name of the one open folder; null when there are several. */
export function vaultQuestion(i18n: I18nService, request: ToolApprovalRequest, onlyVault: string | null): PlainQuestion | null {
  const named = request.source === 'vault' && request.once === true ? SENTENCES[request.tool] : undefined;
  const sentence = named !== undefined && request.args['reopen'] === true ? REOPEN : named;
  if (sentence === undefined || !sayable(sentence, request.args)) {
    return null;
  }
  const args = request.args as Readonly<Record<string, string>>;
  const file = args[sentence.file]!;
  const name = args['document'] ?? file.slice(file.lastIndexOf('/') + 1);
  const words = [args['quote'] === undefined ? '' : `> ${args['quote']}`, args['text'] ?? ''].filter((part) => part !== '').join('\n\n');
  return {
    title: i18n.t(sentence.title, { name: visibleLine(name) }),
    lines: [place(args, file, onlyVault), ...notes(i18n, request, args)].filter((line) => line !== '').map(visibleLine),
    ...(words === '' ? {} : { text: visibleText(words) }),
    confirm: i18n.t(sentence.confirm),
  };
}
