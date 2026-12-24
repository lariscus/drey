/** The notifications of the service window process, through Electron. */
import { Notification } from 'electron';
import type { NoticeBoard, ShownNotice } from './part-notices';

const NOTHING: ShownNotice = { close: () => undefined };

/** Shows nothing. */
export const SILENT_BOARD: NoticeBoard = { prepare: () => undefined, show: () => NOTHING };

export class SystemNotices implements NoticeBoard {
  /** `register` tells the operating system who shows them. */
  constructor(private readonly register: () => Promise<void>) {}

  prepare(): void {
    // Not registered, Windows shows nothing; the dot of the icon still says that something waits.
    void this.register().catch(() => undefined);
  }

  show({ title, body }: Parameters<NoticeBoard['show']>[0], clicked: () => void): ShownNotice {
    if (!Notification.isSupported()) {
      return NOTHING;
    }
    const notification = new Notification({ title, body: body ?? '', silent: true });
    notification.on('click', clicked);
    notification.show();
    return notification;
  }
}
