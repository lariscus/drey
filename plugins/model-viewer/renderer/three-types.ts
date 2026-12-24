/**
 * The part of three.js (r187, bundled as `three.bundle.mjs`) the plugin
 * uses, typed by hand: the repo carries no `@types/three`, and the bundle is
 * loaded at runtime from the plugin's own folder, never imported by the
 * build (ADR-0044 rule 1). Only what the code calls is declared.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): Vec3;
  copy(v: Vec3): Vec3;
  clone(): Vec3;
  add(v: Vec3): Vec3;
  sub(v: Vec3): Vec3;
  multiplyScalar(s: number): Vec3;
  length(): number;
  normalize(): Vec3;
  project(camera: CameraLike): Vec3;
}

export interface Box3Like {
  min: Vec3;
  max: Vec3;
  setFromObject(object: Object3DLike): Box3Like;
  getSize(target: Vec3): Vec3;
  getCenter(target: Vec3): Vec3;
  isEmpty(): boolean;
}

export interface ColorLike {
  r: number;
  g: number;
  b: number;
  set(value: string | number): ColorLike;
  getHexString(): string;
}

export interface MaterialLike {
  name: string;
  color?: ColorLike;
  dispose(): void;
  map?: { dispose(): void } | null;
}

export interface BufferAttributeLike {
  count: number;
}

export interface BufferGeometryLike {
  index: BufferAttributeLike | null;
  attributes: { position?: BufferAttributeLike };
  computeVertexNormals(): void;
  dispose(): void;
}

export interface Object3DLike {
  name: string;
  visible: boolean;
  position: Vec3;
  children: Object3DLike[];
  add(...objects: Object3DLike[]): Object3DLike;
  remove(...objects: Object3DLike[]): Object3DLike;
  traverse(cb: (object: Object3DLike) => void): void;
  updateMatrixWorld(force?: boolean): void;
  lookAt(x: number, y: number, z: number): void;
  isMesh?: boolean;
  geometry?: BufferGeometryLike;
  material?: MaterialLike | MaterialLike[];
}

export interface CameraLike extends Object3DLike {
  fov: number;
  aspect: number;
  near: number;
  far: number;
  up: Vec3;
  updateProjectionMatrix(): void;
}

export interface RendererLike {
  domElement: HTMLCanvasElement;
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setClearColor(color: string, alpha?: number): void;
  render(scene: Object3DLike, camera: CameraLike): void;
  dispose(): void;
}

export interface ControlsLike {
  target: Vec3;
  enableDamping: boolean;
  update(): boolean;
  addEventListener(type: 'change', listener: () => void): void;
  dispose(): void;
}

export interface LoadingManagerLike {
  setURLModifier(modifier: (url: string) => string): LoadingManagerLike;
}

export interface TextureLike {
  dispose(): void;
}

/** The GLTFLoader parser a plugin hook receives. */
export interface GltfParserLike {
  json: { textures?: { source?: number }[] };
  loadTextureImage(textureIndex: number, sourceIndex: number, loader: unknown): Promise<TextureLike>;
}

export interface MaterialCreatorLike {
  preload(): void;
}

type Ctor<T, A extends unknown[] = []> = new (...args: A) => T;

export interface ThreeModule {
  Vector3: Ctor<Vec3, [number?, number?, number?]>;
  Box3: Ctor<Box3Like>;
  Color: Ctor<ColorLike, [string?]>;
  Scene: Ctor<Object3DLike>;
  Group: Ctor<Object3DLike>;
  Mesh: Ctor<Object3DLike, [BufferGeometryLike, MaterialLike]>;
  MeshStandardMaterial: Ctor<MaterialLike, [Record<string, unknown>?]>;
  PerspectiveCamera: Ctor<CameraLike, [number, number, number, number]>;
  WebGLRenderer: Ctor<RendererLike, [Record<string, unknown>]>;
  HemisphereLight: Ctor<Object3DLike, [string, string, number]>;
  DirectionalLight: Ctor<Object3DLike, [string, number]>;
  GridHelper: Ctor<Object3DLike & { material: MaterialLike & { transparent: boolean; opacity: number } }, [number, number, string, string]>;
  Box3Helper: Ctor<Object3DLike, [Box3Like, string]>;
  LoadingManager: Ctor<LoadingManagerLike>;
  TextureLoader: Ctor<object, [LoadingManagerLike?]>;
  GLTFLoader: Ctor<{ register(plugin: (parser: GltfParserLike) => object): unknown; parse(data: ArrayBuffer | string, path: string, onLoad: (gltf: { scene: Object3DLike }) => void, onError: (error: unknown) => void): void }, [LoadingManagerLike?]>;
  OBJLoader: Ctor<{ setMaterials(materials: MaterialCreatorLike): unknown; parse(text: string): Object3DLike }, [LoadingManagerLike?]>;
  MTLLoader: Ctor<{ parse(text: string, path: string): MaterialCreatorLike }, [LoadingManagerLike?]>;
  STLLoader: Ctor<{ parse(data: ArrayBuffer | string): BufferGeometryLike }, [LoadingManagerLike?]>;
  FBXLoader: Ctor<{ parse(data: ArrayBuffer, path: string): Object3DLike }, [LoadingManagerLike?]>;
  OrbitControls: Ctor<ControlsLike, [CameraLike, HTMLElement]>;
}
