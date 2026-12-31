/** `shared/place-map`: the places of a `map` block, where they stand on a map, and the block on paper (ADR-0229). Import from here. */
export { MAP_FENCE, GROUP_COLOURS, placeAddress, placesOf, readPlaces, type Place, type PlaceGroup, type PlaceList, type WrongLine } from './places';
export { canZoom, CREDIT, CREDIT_ADDRESS, movedBy, pointOn, project, TILE_HOST, tilesOn, unproject, viewOfAll, zoomedBy, type MapSize, type MapView, type Point, type Position } from './tiles';
export { paperMap, type ShownMap } from './paper-map';
