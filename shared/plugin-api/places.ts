/** What of Drey's window can be brought up by name (SDK 1.282, ADR-0224): a panel, a view, a page of the settings. */
export type PlaceKind = 'panel' | 'view' | 'settings';

export interface Place {
  readonly kind: PlaceKind;
  readonly id: string;
  /** As the owner reads it. */
  readonly title: string;
  /** The title of the settings page a part of one stands on. */
  readonly on?: string;
}

/** `api.ui.places`. Opening one changes only what is on the screen. */
export interface PlacesApi {
  /** What is there now, plugins included. */
  list(): readonly Place[];
  /** Shows it; false: it is not there any more. */
  open(place: Pick<Place, 'kind' | 'id'>): boolean;
}

/** What Pia opens without a plugin. No ability may name one of its own so. */
export const DREY_OPENS = ['file', 'chat', 'panel', 'view', 'settings'] as const;
export type DreyOpens = (typeof DREY_OPENS)[number];
