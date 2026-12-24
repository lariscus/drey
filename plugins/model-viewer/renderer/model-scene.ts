/**
 * The 3D view of one model tab (req-637): a WebGL canvas, an orbit camera,
 * the four views, the grid and the bounding box with its three measures.
 * Draws on demand only (after a camera move, a resize or a switch), so an
 * idle tab costs nothing. Colours come from the app's tokens and follow a
 * theme switch.
 */
import { formatLength, type LengthUnit } from '../shared/units';
import type { Box3Like, CameraLike, ControlsLike, Object3DLike, RendererLike, ThreeModule, Vec3 } from './three-types';

export type ViewName = 'free' | 'top' | 'front' | 'side';

const DIRECTIONS: Readonly<Record<ViewName, readonly [number, number, number]>> = {
  free: [1, 0.75, 1.3],
  top: [0, 1, 0.0001],
  front: [0, 0, 1],
  side: [1, 0, 0],
};

function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

/** A grid step of 1, 2 or 5 × 10^n that gives roughly ten cells over `extent`. */
function niceStep(extent: number): number {
  const raw = Math.max(extent, 0.001) / 10;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit < 1.5 ? 1 : unit < 3.5 ? 2 : 5) * power;
}

export class ModelScene {
  private readonly renderer: RendererLike;
  private readonly scene: Object3DLike;
  private readonly camera: CameraLike;
  private readonly controls: ControlsLike;
  private readonly labels: HTMLElement;
  private readonly resize: ResizeObserver;
  private readonly themeWatch: MutationObserver;
  private model: Object3DLike | null = null;
  private box: Box3Like | null = null;
  private grid: Object3DLike | null = null;
  private boxHelper: Object3DLike | null = null;
  private showGrid = true;
  private showBox = false;
  private unit: LengthUnit = 'm';
  private frame = 0;

  /** Throws when WebGL is not available (the tab shows its failed state). */
  constructor(
    private readonly three: ThreeModule,
    private readonly host: HTMLElement,
  ) {
    this.renderer = new three.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'mv-canvas';
    host.append(this.renderer.domElement);
    this.labels = document.createElement('div');
    this.labels.className = 'mv-labels';
    host.append(this.labels);

    this.scene = new three.Scene();
    this.camera = new three.PerspectiveCamera(35, 1, 0.01, 1000);
    this.scene.add(new three.HemisphereLight('#ffffff', '#5a5d63', 1.6));
    const sun = new three.DirectionalLight('#ffffff', 2.2);
    sun.position.set(4, 8, 6);
    this.scene.add(sun);
    this.controls = new three.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.requestRender());
    this.renderer.domElement.addEventListener('dblclick', () => this.setView('free'));

    this.resize = new ResizeObserver(() => this.fitCanvas());
    this.resize.observe(host);
    this.themeWatch = new MutationObserver(() => this.applyTheme());
    this.themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'style', 'class'] });
    this.applyTheme();
    this.fitCanvas();
  }

  setModel(object: Object3DLike): void {
    if (this.model !== null) {
      this.scene.remove(this.model);
    }
    this.model = object;
    this.scene.add(object);
    object.updateMatrixWorld(true);
    const box = new this.three.Box3().setFromObject(object);
    this.box = box.isEmpty() ? null : box;
    this.rebuildHelpers();
    this.setView('free');
  }

  setView(view: ViewName): void {
    const box = this.box;
    if (box === null) {
      this.requestRender();
      return;
    }
    const center = box.getCenter(new this.three.Vector3());
    const size = box.getSize(new this.three.Vector3());
    const radius = Math.max(size.length() / 2, 0.001);
    // The narrower of the two angles decides: a tall, thin view must fit the model's width too.
    const half = ((this.camera.fov / 2) * Math.PI) / 180;
    const narrow = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
    const distance = (radius / Math.sin(narrow)) * 1.05;
    const [x, y, z] = DIRECTIONS[view];
    const direction = new this.three.Vector3(x, y, z).normalize();
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(center).add(direction.multiplyScalar(distance));
    this.camera.near = distance / 100;
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.update();
    this.requestRender();
  }

  setGrid(on: boolean): void {
    this.showGrid = on;
    if (this.grid !== null) {
      this.grid.visible = on;
    }
    this.requestRender();
  }

  setBoundingBox(on: boolean): void {
    this.showBox = on;
    if (this.boxHelper !== null) {
      this.boxHelper.visible = on;
    }
    this.requestRender();
  }

  setUnit(unit: LengthUnit): void {
    this.unit = unit;
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.themeWatch.disconnect();
    this.controls.dispose();
    this.scene.traverse((node) => {
      node.geometry?.dispose();
      const materials = node.material === undefined ? [] : Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.remove();
  }

  private rebuildHelpers(): void {
    for (const helper of [this.grid, this.boxHelper]) {
      if (helper !== null) {
        this.scene.remove(helper);
        helper.geometry?.dispose();
        (helper.material as { dispose(): void } | undefined)?.dispose();
      }
    }
    this.grid = null;
    this.boxHelper = null;
    const box = this.box;
    if (box === null) {
      return;
    }
    const size = box.getSize(new this.three.Vector3());
    const center = box.getCenter(new this.three.Vector3());
    const footprint = Math.max(size.x, size.z) * 2;
    const step = niceStep(footprint);
    const cells = Math.max(2, Math.ceil(footprint / step / 2) * 2);
    const grid = new this.three.GridHelper(cells * step, cells, token('--text-4', '#888888'), token('--divider-faint', '#444444'));
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    grid.position.set(center.x, box.min.y, center.z);
    grid.visible = this.showGrid;
    this.grid = grid;
    const helper = new this.three.Box3Helper(box, token('--accent', '#86b0dc'));
    helper.visible = this.showBox;
    this.boxHelper = helper;
    this.scene.add(grid, helper);
  }

  private applyTheme(): void {
    this.renderer.setClearColor(token('--surface-content', '#0f1012'), 1);
    this.rebuildHelpers();
    this.requestRender();
  }

  private fitCanvas(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(width, height, true);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.renderer.render(this.scene, this.camera);
      this.drawLabels();
    });
  }

  /** The three measures beside the box edges, as DOM text (sharp at any zoom, the app's font). */
  private drawLabels(): void {
    this.labels.replaceChildren();
    const box = this.box;
    if (!this.showBox || box === null) {
      return;
    }
    const { min, max } = box;
    const V = (x: number, y: number, z: number): Vec3 => new this.three.Vector3(x, y, z);
    const edges: [Vec3, number][] = [
      [V((min.x + max.x) / 2, min.y, max.z), max.x - min.x],
      [V(max.x, min.y, (min.z + max.z) / 2), max.z - min.z],
      [V(min.x, (min.y + max.y) / 2, max.z), max.y - min.y],
    ];
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    for (const [point, length] of edges) {
      const p = point.project(this.camera);
      if (p.z > 1) {
        continue;
      }
      const label = document.createElement('span');
      label.className = 'mv-label';
      label.textContent = formatLength(length, this.unit);
      label.style.left = `${((p.x + 1) / 2) * width}px`;
      label.style.top = `${((1 - p.y) / 2) * height}px`;
      this.labels.append(label);
    }
  }
}
