/**
 * What the Details pane reports about a loaded model (req-637): its bounding
 * box in metres, the geometry counts and the materials with their base
 * colour. Pure over the three.js object, so the specs measure real loads.
 */
import type { Dimensions } from '../shared/units';
import type { MaterialLike, Object3DLike, ThreeModule } from './three-types';

export interface MaterialInfo {
  readonly name: string;
  /** `#rrggbb`, or null for a material without a base colour. */
  readonly color: string | null;
}

export interface ModelStats {
  readonly size: Dimensions;
  readonly polygons: number;
  readonly vertices: number;
  readonly meshes: number;
  readonly materials: readonly MaterialInfo[];
}

function materialsOf(material: MaterialLike | MaterialLike[] | undefined): MaterialLike[] {
  if (material === undefined) {
    return [];
  }
  return Array.isArray(material) ? material : [material];
}

export function modelStats(three: ThreeModule, object: Object3DLike): ModelStats {
  object.updateMatrixWorld(true);
  const box = new three.Box3().setFromObject(object);
  const size = box.isEmpty() ? new three.Vector3(0, 0, 0) : box.getSize(new three.Vector3());
  let polygons = 0;
  let vertices = 0;
  let meshes = 0;
  const seen = new Set<MaterialLike>();
  const materials: MaterialInfo[] = [];
  object.traverse((node) => {
    if (node.isMesh !== true || node.geometry === undefined) {
      return;
    }
    meshes++;
    const positions = node.geometry.attributes.position?.count ?? 0;
    vertices += positions;
    polygons += Math.floor((node.geometry.index?.count ?? positions) / 3);
    for (const material of materialsOf(node.material)) {
      if (seen.has(material)) {
        continue;
      }
      seen.add(material);
      materials.push({ name: material.name, color: material.color === undefined ? null : `#${material.color.getHexString()}` });
    }
  });
  return { size: { width: size.x, depth: size.z, height: size.y }, polygons, vertices, meshes, materials };
}
