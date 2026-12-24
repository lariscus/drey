/**
 * `src/app/states` — the shared states of a surface: empty, loading, failed
 * (`<app-state>`, `createStateElement`) and the one toast (`ToastService`,
 * `<app-toast-host>`) — req-413.
 */
export { State } from './state';
export { createStateElement, type StateActionSpec, type StateKind, type StateSpec } from './state-dom';
export { ToastHost } from './toast-host';
export { ToastService, type ToastAction, type ToastSpec } from './toast.service';
