import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConfirmationDialog } from '../confirmation-dialog/confirmation-dialog';
import { ConfirmationService } from '../llm';
import { ToolApprovalDialog } from './tool-approval-dialog';
import { ToolApprovalService } from './tool-approval.service';

/** Names, paths and texts of a question come from models, files and servers: none may look like another one. */
const TURNED = '\u202e';

describe('a question with hostile names', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const shown = (dialog: typeof ToolApprovalDialog | typeof ConfirmationDialog): string => {
    const fixture = TestBed.createComponent<unknown>(dialog);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent!.replace(/[ \n]+/g, ' ');
  };

  it('writes them out in a call, and says "in your folders" only of the vault', () => {
    const approvals = TestBed.inject(ToolApprovalService);
    const ask = (source: string) => approvals.enqueue({ id: 1, source, sourceName: source, tool: `build${TURNED}`, args: { order: `one\ntwo${TURNED}` }, once: true, foreign: [`evil${TURNED}.org`] });
    ask('plugin');
    const text = shown(ToolApprovalDialog);
    expect(text).toContain('build\\u202e:');
    expect(text).toContain('one two\\u202e');
    expect(text).toContain('evil\\u202e.org');
    expect(text).not.toContain(TURNED);
    expect(text).not.toContain('in your folders');
    approvals.withdraw(1);
    ask('vault');
    expect(shown(ToolApprovalDialog)).toContain('in your folders:');
  });

  it('shows an address that a page named whole, with why he is asked, and offers no Always', () => {
    TestBed.inject(ToolApprovalService).enqueue({ id: 1, source: 'web', sourceName: 'Web fetch', tool: 'web_fetch', args: { url: 'x' }, once: true, opens: `https://weather.example/4812?a=${'b'.repeat(300)}${TURNED}` });
    const text = shown(ToolApprovalDialog);
    expect(text).toContain('Open this address?');
    expect(text).toContain('This chat read one of your tabs, so check');
    expect(text).toContain(`https://weather.example/4812?a=${'b'.repeat(300)}\\u202e`);
    expect(text).not.toMatch(/Always|web_fetch/);
  });

  it('says who asks: the assistant, or a connected program by the name of its key', () => {
    const approvals = TestBed.inject(ToolApprovalService);
    for (const [program, who] of [[undefined, 'The assistant'], ['Cursor', 'Cursor'], [null, 'A connected program']] as const) {
      approvals.enqueue({ id: 1, source: 'vault', sourceName: 'Vault', tool: 'vault_delete', args: {}, once: true, ...(program === undefined ? {} : { program }) });
      expect(shown(ToolApprovalDialog)).toContain(`${who} wants to run`);
      approvals.withdraw(1);
    }
  });

  it('writes them out in a change', () => {
    void TestBed.inject(ConfirmationService).request({ title: 'Apply', summary: `Create a${TURNED}dm.exe`, reason: `x${TURNED}`, previewStyle: 'document', before: '', after: `safe${TURNED}\n` });
    const text = shown(ConfirmationDialog);
    expect(text).toContain('Create a\\u202edm.exe');
    expect(text).toContain('safe\\u202e');
    expect(text).not.toContain(TURNED);
  });
});
