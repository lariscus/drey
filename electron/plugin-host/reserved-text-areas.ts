/**
 * The text areas of Crew, which is released on its own. Drey keeps them free: no key of the core lies in one
 * (`plugin-catalog.spec.ts`), so a new text in Drey cannot shut out an installed Crew, and no other plugin gets
 * one, also while Crew is not there.
 */
import type { TextOwner } from './plugin-catalog';

export const RESERVED_TEXT_AREAS: TextOwner = {
  id: 'tickets',
  name: 'Crew',
  textAreas: [
    'agents', 'answer', 'app_bar', 'autopilot',
    'board.accept', 'board.action', 'board.assign', 'board.block', 'board.busy',
    'board.cancel', 'board.continue_with', 'board.delete', 'board.first_commit', 'board.fix', 'board.menu', 'board.new_idea',
    'board.position', 'board.project_chip', 'board.refusal', 'board.send_back', 'board.send_back_confirm', 'board.sendback',
    'board.status', 'capacity', 'card', 'chat.ask', 'chat.assign', 'chat.build', 'chat.card', 'chat.carried', 'chat.command',
    'chat.effort', 'chat.event', 'chat.failed', 'chat.failure', 'chat.handover', 'chat.list', 'chat.model', 'chat.need',
    'chat.old', 'chat.pad', 'chat.phone', 'chat.pia', 'chat.rename', 'chat.run', 'chat.thinking.writing', 'chat.tool',
    'chat.topic', 'choice', 'common.dismiss', 'concept', 'crew.order', 'crew.pad', 'crew.panel', 'crew.phone', 'crew.pia',
    'crew.profiles', 'crew.transport', 'decision.waiting_go_to_card', 'flow', 'mc', 'menu', 'notes', 'persona', 'phone', 'plan',
    'projects', 'proposal', 'release', 'result', 'review', 'run', 'running', 'service_view', 'settings.pad', 'settings.phone', 'shape',
    'shell', 'skills', 'status.autopilot', 'status.needs_elsewhere', 'status.needs_you', 'ticket', 'transcript.diagnostics',
    'transcript.error', 'transcript.failed_count', 'transcript.paused', 'transcript.stream_empty', 'transcript.turn_finished',
    'work',
  ],
};
