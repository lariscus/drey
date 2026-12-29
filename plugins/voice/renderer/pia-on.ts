/** What the voice has only in Pia's chat: it is there while she is switched on. */
import type { DreyPluginApi, Unsubscribe } from '../../../shared/plugin-api/renderer';

/** `begin` registers and answers what takes it back; `silence` ends what is being said and heard when she goes. */
export function whilePiaIsOn(api: { readonly conversations: Pick<DreyPluginApi['conversations'], 'piaOn' | 'onPiaChange'> }, begin: () => readonly Unsubscribe[], silence: () => void): void {
  let offs: readonly Unsubscribe[] = [];
  const follow = (): void => {
    const on = api.conversations.piaOn();
    if (on && offs.length === 0) {
      offs = begin();
    } else if (!on && offs.length > 0) {
      offs.forEach((off) => off());
      offs = [];
      silence();
    }
  };
  follow();
  api.conversations.onPiaChange(follow);
}
