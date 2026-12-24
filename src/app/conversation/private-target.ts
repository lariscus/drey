import type { AdmittedAttachments, AdaptedTarget } from '../../../shared/conversation';

/**
 * SDK 1.189 (ADR-0141): the target a turn is sent through once main admitted its attachments. When one came from a
 * *Private* folder (`admitted.private`, admitted only for a target whose reader may read Private), its `send` carries
 * `readPrivate`, so the target binds its conversation; otherwise the target as it is.
 */
export function bindingTarget(target: AdaptedTarget, admitted: Pick<AdmittedAttachments, 'private'>): AdaptedTarget {
  if (admitted.private !== true) {
    return target;
  }
  return {
    id: target.id,
    label: target.label,
    ...(target.stops === undefined ? {} : { stops: target.stops }),
    ...(target.readsFiles === undefined ? {} : { readsFiles: () => target.readsFiles?.() === true }),
    send: (text, options) => {
      const bound = { ...options, readPrivate: true as const };
      return target.send(text, bound);
    },
  };
}
