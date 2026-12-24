/**
 * Turns the bytes of a model file into a three.js object (req-637). Every
 * file a model references (a .gltf's .bin and textures, an .obj's .mtl and
 * its textures) is read through `ModelFiles` — the vault — and handed to
 * three.js as a blob URL; an address that is not one of them resolves to
 * nothing, so a model can never make the viewer reach the network.
 */
import type { ViewerFormat } from '../shared/formats';
import { decodeDataUri, packGlb } from '../shared/glb-pack';
import { externalResources, imageMimeOf, objMaterialLibraries, resolveRelative } from '../shared/gltf-resources';
import type { GltfParserLike, LoadingManagerLike, MaterialLike, Object3DLike, ThreeModule } from './three-types';

interface GltfDoc {
  buffers?: { byteLength: number; uri?: string }[];
  bufferViews?: { buffer: number; byteOffset?: number }[];
  [key: string]: unknown;
}

/** Where the referenced files come from. */
export interface ModelFiles {
  /** The bytes at a vault path; rejects when the file is missing. */
  read(path: string): Promise<Uint8Array>;
  /** A URL for bytes (the renderer: a blob URL; it revokes them in `dispose`). */
  url(bytes: Uint8Array, mime: string): string;
}

/** A load that failed for a reason the owner can act on; `detail` is shown under the sentence. */
export class ModelLoadError extends Error {
  constructor(
    readonly reason: 'missing' | 'unreadable' | 'unsupported',
    readonly detail: string,
  ) {
    super(detail);
  }
}

export interface LoadedModel {
  readonly object: Object3DLike;
  /** The referenced files that were read (for the Details pane's file count and size). */
  readonly extraFiles: readonly { readonly path: string; readonly size: number }[];
}

const decoder = new TextDecoder('utf-8');

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function readAll(files: ModelFiles, refs: readonly { uri: string; path: string | null }[]): Promise<Map<string, { path: string; bytes: Uint8Array }>> {
  const map = new Map<string, { path: string; bytes: Uint8Array }>();
  for (const ref of refs) {
    if (ref.path === null) {
      throw new ModelLoadError('unsupported', ref.uri);
    }
    try {
      map.set(ref.uri, { path: ref.path, bytes: await files.read(ref.path) });
    } catch {
      throw new ModelLoadError('missing', ref.uri);
    }
  }
  return map;
}

/** A manager whose every address is one of `urls`; anything else becomes an empty data URL. */
function managerFor(three: ThreeModule, urls: ReadonlyMap<string, string>): LoadingManagerLike {
  const manager = new three.LoadingManager();
  manager.setURLModifier((url) => urls.get(url) ?? urls.get(decodeSafe(url)) ?? (url.startsWith('blob:') || url.startsWith('data:') ? url : 'data:,'));
  return manager;
}

function decodeSafe(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/**
 * Textures load as pictures (`TextureLoader` → an `<img>`), never through `fetch`: the page allows
 * `blob:` and `data:` pictures but no `fetch` of them, which three's default `ImageBitmapLoader` uses.
 */
function imageTexturePlugin(three: ThreeModule, manager: LoadingManagerLike): (parser: GltfParserLike) => object {
  return (parser) => ({
    name: 'drey_image_textures',
    loadTexture: (index: number) => {
      const source = parser.json.textures?.[index]?.source;
      return source === undefined ? null : parser.loadTextureImage(index, source, new three.TextureLoader(manager));
    },
  });
}

function parseGltf(three: ThreeModule, data: ArrayBuffer, manager: LoadingManagerLike): Promise<Object3DLike> {
  return new Promise((resolve, reject) => {
    const loader = new three.GLTFLoader(manager);
    loader.register(imageTexturePlugin(three, manager));
    loader.parse(data, '', (gltf) => resolve(gltf.scene), (error) => reject(error));
  });
}

/** The bytes of every buffer of a .gltf: inline `data:` decoded, external files read from the vault. */
async function gltfBuffers(json: GltfDoc, path: string, files: ModelFiles): Promise<{ buffers: Uint8Array[]; read: { path: string; size: number }[] }> {
  const buffers: Uint8Array[] = [];
  const read: { path: string; size: number }[] = [];
  for (const buffer of json.buffers ?? []) {
    if (buffer.uri === undefined) {
      throw new ModelLoadError('unreadable', path);
    }
    const inline = buffer.uri.startsWith('data:') ? decodeDataUri(buffer.uri) : null;
    if (inline !== null) {
      buffers.push(inline);
      continue;
    }
    const file = (await readAll(files, [{ uri: buffer.uri, path: resolveRelative(path, buffer.uri) }])).get(buffer.uri);
    if (file === undefined) {
      throw new ModelLoadError('missing', buffer.uri);
    }
    buffers.push(file.bytes);
    read.push({ path: file.path, size: file.bytes.byteLength });
  }
  return { buffers, read };
}

async function loadGltf(three: ThreeModule, path: string, bytes: Uint8Array, files: ModelFiles): Promise<LoadedModel> {
  let json: GltfDoc;
  try {
    json = JSON.parse(decoder.decode(bytes)) as GltfDoc;
  } catch {
    throw new ModelLoadError('unreadable', path);
  }
  const { buffers, read } = await gltfBuffers(json, path, files);
  const bufferUris = new Set((json.buffers ?? []).map((b) => b.uri));
  const images = await readAll(files, externalResources(json, path).filter((r) => !bufferUris.has(r.uri)));
  const urls = new Map<string, string>();
  for (const [uri, file] of images) {
    urls.set(uri, files.url(file.bytes, imageMimeOf(file.path)));
    read.push({ path: file.path, size: file.bytes.byteLength });
  }
  const glb = packGlb(json, buffers);
  const object = await parseGltf(three, arrayBufferOf(glb), managerFor(three, urls));
  return { object, extraFiles: read };
}

/** Texture names an .mtl references (`map_Kd textures/wood.jpg`). */
function mtlTextures(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:map_\w+|bump|disp|norm)\s+(?:-\S+\s+\S+\s+)*(\S.*?)\s*$/i.exec(line);
    if (match !== null && !out.includes(match[1])) {
      out.push(match[1]);
    }
  }
  return out;
}

async function loadObj(three: ThreeModule, path: string, bytes: Uint8Array, files: ModelFiles): Promise<LoadedModel> {
  const text = decoder.decode(bytes);
  const extraFiles: { path: string; size: number }[] = [];
  const urls = new Map<string, string>();
  const loader = new three.OBJLoader(managerFor(three, urls));
  for (const lib of objMaterialLibraries(text, path)) {
    // A missing .mtl leaves the model grey rather than failing it: the geometry is what the viewer is for.
    const found = await readAll(files, [lib]).catch(() => null);
    const mtl = found?.get(lib.uri);
    if (mtl === undefined) {
      continue;
    }
    extraFiles.push({ path: mtl.path, size: mtl.bytes.byteLength });
    const mtlText = decoder.decode(mtl.bytes);
    for (const texture of mtlTextures(mtlText)) {
      const texPath = resolveRelative(mtl.path, texture);
      const texBytes = texPath === null ? null : await files.read(texPath).catch(() => null);
      if (texPath !== null && texBytes !== null) {
        urls.set(texture, files.url(texBytes, imageMimeOf(texPath)));
        extraFiles.push({ path: texPath, size: texBytes.byteLength });
      }
    }
    const materials = new three.MTLLoader(managerFor(three, urls)).parse(mtlText, '');
    materials.preload();
    loader.setMaterials(materials);
  }
  return { object: loader.parse(text), extraFiles };
}

function neutralMaterial(three: ThreeModule): MaterialLike {
  return new three.MeshStandardMaterial({ color: '#9aa0a7', metalness: 0.05, roughness: 0.8 });
}

/** Loads one model; throws `ModelLoadError` for what the owner can fix, anything else for a broken file. */
export async function loadModel(three: ThreeModule, format: ViewerFormat, path: string, bytes: Uint8Array, files: ModelFiles): Promise<LoadedModel> {
  switch (format) {
    case 'gltf':
      return loadGltf(three, path, bytes, files);
    case 'glb':
      return { object: await parseGltf(three, arrayBufferOf(bytes), managerFor(three, new Map())), extraFiles: [] };
    case 'obj':
      return loadObj(three, path, bytes, files);
    case 'stl': {
      const geometry = new three.STLLoader().parse(arrayBufferOf(bytes));
      geometry.computeVertexNormals();
      const mesh = new three.Mesh(geometry, neutralMaterial(three));
      mesh.name = path.slice(path.lastIndexOf('/') + 1);
      return { object: mesh, extraFiles: [] };
    }
    case 'fbx':
      // Embedded textures come with the file; external ones resolve to nothing (the model shows untextured).
      return { object: new three.FBXLoader(managerFor(three, new Map())).parse(arrayBufferOf(bytes), ''), extraFiles: [] };
  }
}
