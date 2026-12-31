/**
 * The pictures of the maps (ADR-0229) come from OpenStreetMap, whose rules ask a program to say which one it is: the
 * window's own User-Agent reads as a browser. Only this host gets the other one.
 * https://operations.osmfoundation.org/policies/tiles/
 */
import type { Session } from 'electron';
import { TILE_HOST } from '../shared/place-map';

const ABOUT = 'https://github.com/lariscus/drey';

export function identifyToTiles(session: Pick<Session, 'webRequest'>, version: string): void {
  session.webRequest.onBeforeSendHeaders({ urls: [`https://${TILE_HOST}/*`] }, ({ requestHeaders }, callback) =>
    callback({ requestHeaders: { ...requestHeaders, 'User-Agent': `Drey/${version} (+${ABOUT})` } }),
  );
}
