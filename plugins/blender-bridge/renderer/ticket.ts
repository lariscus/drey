/** Hands a ticket of the Blender chat to Crew, and tells the model when Crew went away since the turn began. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TicketRequest } from '../shared/ipc';
import type { Bridge } from './dom';

/** Crew's command for a ticket another plugin hands over; registered only while Crew is switched on. */
const CREATE_TICKET = 'tickets.createTicket';

/** Whether Crew is there to take a ticket: only then does a turn offer to hand one over. */
export const takesTickets = (api: DreyPluginApi): boolean => api.commands.has(CREATE_TICKET);

export function handOverTicket(api: DreyPluginApi, bridge: Bridge, request: TicketRequest): void {
  const ok = takesTickets(api);
  if (ok) {
    api.commands.run(CREATE_TICKET, { title: request.title, description: request.description, imageBase64: request.imageBase64 });
  }
  void bridge.call('ticketDone', { id: request.id, ok }).catch(() => undefined);
}
