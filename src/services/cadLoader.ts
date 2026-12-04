import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import type {
  CadFormat,
  CadModelStats,
  CadPartNode,
  LoadedCadModel,
  TessellationQuality,
} from '@/src/types/cad';
import type { OcctImportResult, OcctMeshData, OcctTreeNode } from '@/src/types/occt';

const BREP_EXTENSIONS = new Set(['step', 'stp', 'iges', 'igs', 'brep']);

const DEFLECTION_MAP: Record<TessellationQuality, { linearDeflection: number; angularDeflection: number }> = {
  coarse: { linearDeflection: 0.008, angularDeflection: 0.75 },
  standard: { linearDeflection: 0.0015, angularDeflection: 0.42 },
  fine: { linearDeflection: 0.0003, angularDeflection: 0.2 },
};

let stepWorker: Worker | null = null;
let jobCounter = 0;
let activeReject: ((err: Error) => void) | null = null;

function getStepWorker(): Worker {
  if (!stepWorker) {
    stepWorker = new Worker('/occt/step-worker.js');
  }
  return stepWorker;
}

export function abortCadLoading(): void {
  if (stepWorker) {
    stepWorker.terminate();
    stepWorker = null;
  }
  if (activeReject) {
    const reject = activeReject;
    activeReject = null;
    const err = new Error('CAD loading cancelled.');
    err.name = 'AbortError';
    reject(err);
  }
}

export function isBrepExtension(ext: string): boolean {
  return BREP_EXTENSIONS.has(ext.toLowerCase());
}

export function detectCadFormat(fileName: string): CadFormat | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'step':
    case 'stp':
      return 'STEP';
    case 'iges':
    case 'igs':
      return 'IGES';
    case 'brep':
      return 'BREP';
    case 'stl':
      return 'STL';
    case 'obj':
      return 'OBJ';
    case 'gltf':
      return 'GLTF';
    case 'glb':
      return 'GLB';
    case '3mf':
      return '3MF';
    default:
      return null;
  }
}

function runOcctWorker(
  format: 'step' | 'iges' | 'brep',
  buffer: ArrayBuffer,
  quality: TessellationQuality,
  onProgress?: (pct: number, label: string) => void,
): Promise<OcctImportResult> {
  return new Promise((resolve, reject) => {
    const worker = getStepWorker();
    const jobId = ++jobCounter;
    const { linearDeflection, angularDeflection } = DEFLECTION_MAP[quality];
    const sizeMb = buffer.byteLength / (1024 * 1024);
    activeReject = reject;

    const cleanup = () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      if (activeReject === reject) {
        activeReject = null;
      }
    };

    const handleMessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || msg.id !== jobId) return;

      if (msg.type === 'progress') {
        const label =
          msg.stage === 'initializing'
            ? 'Initializing OpenCascade WASM engine...'
            : msg.stage === 'parsing'
              ? sizeMb >= 25
                ? `Tessellating ${format.toUpperCase()} B-Rep (${sizeMb.toFixed(0)} MB — single-core WASM may take 30–120s)...`
                : `Tessellating ${format.toUpperCase()} B-Rep geometry...`
              : 'Building 3D scene hierarchy...';
        onProgress?.(msg.progress ?? 50, label);
        return;
      }

      cleanup();

      if (msg.type === 'error') {
        reject(new Error(msg.error || `Failed to parse ${format.toUpperCase()} file.`));
      } else if (msg.type === 'result') {
        resolve(msg.result as OcctImportResult);
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'OCCT worker crashed while reading CAD file.'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    // Clone slice so rawBuffer stays intact for re-tessellation
    const copy = new Uint8Array(buffer.slice(0));
    worker.postMessage(
      {
        id: jobId,
        format,
        buffer: copy,
        params: {
          linearUnit: 'millimeter',
          linearDeflectionType: 'bounding_box_ratio',
          linearDeflection,
          angularDeflection,
        },
      },
      [copy.buffer],
    );
  });
}

function rgbTupleToColor(rgb?: [number, number, number] | null): THREE.Color {
  if (!rgb || rgb.length < 3) return new THREE.Color(0x94a3b8);
  const [r, g, b] = rgb;
  // occt-import-js outputs normalized 0..1 floats
  return new THREE.Color(r, g, b);
}

function buildMeshFromOcct(meshData: OcctMeshData, meshIndex: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();

  const posArray =
    meshData.attributes.position.array instanceof Float32Array
      ? meshData.attributes.position.array
      : new Float32Array(meshData.attributes.position.array);
  geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));

  if (meshData.attributes.normal?.array) {
    const normArray =
      meshData.attributes.normal.array instanceof Float32Array
        ? meshData.attributes.normal.array
        : new Float32Array(meshData.attributes.normal.array);
    geometry.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
  } else {
    geometry.computeVertexNormals();
  }

  if (meshData.index?.array) {
    const idxArray =
      meshData.index.array instanceof Uint32Array
        ? meshData.index.array
        : new Uint32Array(meshData.index.array);
    geometry.setIndex(new THREE.BufferAttribute(idxArray, 1));
  }

  const baseColor = rgbTupleToColor(meshData.color);
  const baseHex = '#' + baseColor.getHexString();

  // Support per-face AP214/STEP colors when brep_faces carry distinct face colors
  const brepFaces = meshData.brep_faces;
  const hasMultiFaceColors =
    Array.isArray(brepFaces) &&
    brepFaces.length > 0 &&
    brepFaces.some((f) => f.color && f.color.length === 3);

  let mesh: THREE.Mesh;

  if (hasMultiFaceColors && geometry.index) {
    const indexCount = geometry.index.count;
    const materials: THREE.MeshStandardMaterial[] = [];
    const cadColors: THREE.Color[] = [];
    const colorToMatIdx = new Map<string, number>();

    const getMatIdx = (c: THREE.Color): number => {
      const hex = c.getHexString();
      const existing = colorToMatIdx.get(hex);
      if (existing !== undefined) return existing;
      const idx = materials.length;
      colorToMatIdx.set(hex, idx);
      cadColors.push(c.clone());
      materials.push(
        new THREE.MeshStandardMaterial({
          color: c,
          metalness: 0.35,
          roughness: 0.42,
          side: THREE.DoubleSide,
        }),
      );
      return idx;
    };

    geometry.clearGroups();
    let cursorTri = 0;

    for (const face of brepFaces!) {
      if (face.first > cursorTri) {
        const gapCount = (face.first - cursorTri) * 3;
        if (gapCount > 0) {
          geometry.addGroup(cursorTri * 3, gapCount, getMatIdx(baseColor));
        }
      }
      const triCount = face.last - face.first + 1;
      const vertStart = face.first * 3;
      const vertCount = triCount * 3;
      if (vertCount > 0 && vertStart < indexCount) {
        const clampedCount = Math.min(vertCount, indexCount - vertStart);
        const faceColor = face.color ? rgbTupleToColor(face.color) : baseColor;
        geometry.addGroup(vertStart, clampedCount, getMatIdx(faceColor));
      }
      cursorTri = Math.max(cursorTri, face.last + 1);
    }

    const totalTris = Math.floor(indexCount / 3);
    if (cursorTri < totalTris) {
      geometry.addGroup(cursorTri * 3, (totalTris - cursorTri) * 3, getMatIdx(baseColor));
    }

    mesh = new THREE.Mesh(geometry, materials.length === 1 ? materials[0] : materials);
    mesh.userData.cadColors = cadColors;
    mesh.userData.cadPrimaryHex = baseHex;
  } else {
    const material = new THREE.MeshStandardMaterial({
      color: baseColor,
      metalness: 0.35,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });
    mesh = new THREE.Mesh(geometry, material);
    mesh.userData.cadColors = [baseColor.clone()];
    mesh.userData.cadPrimaryHex = baseHex;
  }

  mesh.name = meshData.name?.trim() || `Part_${meshIndex + 1}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (Array.isArray(brepFaces) && brepFaces.length > 0) {
    mesh.userData.brepFaces = brepFaces.map((f) => ({ first: f.first, last: f.last }));
  }
  return mesh;
}

function buildGroupFromOcctResult(result: OcctImportResult): THREE.Group {
  const rootGroup = new THREE.Group();
  rootGroup.name = result.root?.name || 'Assembly';

  const builtMeshes = result.meshes.map((m, idx) => buildMeshFromOcct(m, idx));
  const usedIndices = new Set<number>();

  const traverse = (node: OcctTreeNode, parent: THREE.Group, depth: number) => {
    const group = new THREE.Group();
    group.name = node.name?.trim() || (depth === 0 ? 'Assembly' : 'Subassembly');

    if (Array.isArray(node.meshes)) {
      for (const idx of node.meshes) {
        const m = builtMeshes[idx];
        if (!m) continue;
        // Clone if instanced across multiple nodes
        const instance = usedIndices.has(idx) ? m.clone() : m;
        if (usedIndices.has(idx)) {
          instance.userData = { ...m.userData };
        }
        usedIndices.add(idx);
        group.add(instance);
      }
    }

    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        traverse(child, group, depth + 1);
      }
    }

    if (group.children.length > 0) {
      parent.add(group);
    }
  };

  if (result.root) {
    traverse(result.root, rootGroup, 0);
  }

  // Add any orphan meshes not referenced in root tree
  builtMeshes.forEach((m, idx) => {
    if (!usedIndices.has(idx)) {
      rootGroup.add(m);
    }
  });

  // Unwrap redundant single wrapper if rootGroup has 1 Group child
  if (rootGroup.children.length === 1 && rootGroup.children[0] instanceof THREE.Group) {
    return rootGroup.children[0];
  }

  return rootGroup;
}

function countGeometryMetrics(geom: THREE.BufferGeometry): { verts: number; tris: number } {
  const verts = geom.attributes.position ? geom.attributes.position.count : 0;
  const tris = geom.index
    ? Math.round(geom.index.count / 3)
    : Math.round(verts / 3);
  return { verts, tris };
}

function buildPartTree(object: THREE.Object3D, prefix = 'node'): CadPartNode[] {
  const nodes: CadPartNode[] = [];

  object.children.forEach((child, idx) => {
    const id = `${prefix}_${idx}`;
    if (child instanceof THREE.Mesh) {
      const { verts, tris } = countGeometryMetrics(child.geometry);
      const colorHex =
        typeof child.userData.cadPrimaryHex === 'string'
          ? child.userData.cadPrimaryHex
          : child.material instanceof THREE.MeshStandardMaterial
            ? '#' + child.material.color.getHexString()
            : undefined;
      nodes.push({
        id,
        name: child.name || `Body_${idx + 1}`,
        meshUuids: [child.uuid],
        visible: child.visible,
        children: [],
        vertexCount: verts,
        triangleCount: tris,
        colorHex,
      });
    } else if (child.children.length > 0) {
      const children = buildPartTree(child, id);
      if (children.length > 0) {
        const meshUuids = children.flatMap((c) => c.meshUuids);
        const vertexCount = children.reduce((acc, c) => acc + c.vertexCount, 0);
        const triangleCount = children.reduce((acc, c) => acc + c.triangleCount, 0);
        nodes.push({
          id,
          name: child.name || `Group_${idx + 1}`,
          meshUuids,
          visible: children.every((c) => c.visible),
          children,
          vertexCount,
          triangleCount,
        });
      }
    }
  });

  return nodes;
}

function normalizeAndPrepareGroup(group: THREE.Group): void {
  // Ensure every mesh has normals, shadows, and cached CAD color metadata
  let meshIdx = 0;
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      meshIdx += 1;
      if (!child.name) {
        child.name = `Body_${meshIdx}`;
      }
      if (!child.geometry.attributes.normal) {
        child.geometry.computeVertexNormals();
      }
      child.castShadow = true;
      child.receiveShadow = true;

      if (!child.userData.cadColors) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const colors: THREE.Color[] = mats.map((m) => {
          if (m && 'color' in m && m.color instanceof THREE.Color) {
            return m.color.clone();
          }
          return new THREE.Color(0x60a5fa);
        });
        child.userData.cadColors = colors;
        child.userData.cadPrimaryHex = '#' + (colors[0]?.getHexString() ?? '60a5fa');
      }
    }
  });

  // Measure bounding box BEFORE centering so dimensions are accurate
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    // Center X/Z at origin and sit flush on Y = 0 ground plane
    group.position.set(-center.x, -box.min.y, -center.z);
    group.updateMatrixWorld(true);
  }

  // Record each mesh's resting local position & direction from assembly center for Explode View
  const centeredBox = new THREE.Box3().setFromObject(group);
  const assemblyCenter = centeredBox.getCenter(new THREE.Vector3());

  const meshBox = new THREE.Box3();
  const meshCenter = new THREE.Vector3();
  const parentQuat = new THREE.Quaternion();

  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.userData.basePosition = child.position.clone();
      if (!child.geometry.boundingBox) {
        child.geometry.computeBoundingBox();
      }
      if (child.geometry.boundingBox) {
        meshBox.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld);
        meshBox.getCenter(meshCenter);
      } else {
        meshCenter.copy(assemblyCenter);
      }
      const dir = meshCenter.clone().sub(assemblyCenter);
      if (dir.lengthSq() < 1e-6) {
        dir.set(0, 1, 0);
      } else {
        dir.normalize();
      }
      // Store explosion direction in parent's local coordinate space
      if (child.parent) {
        child.parent.getWorldQuaternion(parentQuat);
        dir.applyQuaternion(parentQuat.invert());
      }
      child.userData.explodeDir = dir;
    }
  });
}

export async function parseCadBuffer(
  fileName: string,
  buffer: ArrayBuffer,
  tessellation: TessellationQuality = 'standard',
  onProgress?: (pct: number, label: string) => void,
): Promise<LoadedCadModel> {
  const format = detectCadFormat(fileName);
  if (!format) {
    const ext = fileName.split('.').pop() || 'unknown';
    throw new Error(
      `Unsupported file format ".${ext}". Supported formats: STEP (.step, .stp), IGES (.iges, .igs), BREP, STL, OBJ, GLTF/GLB, 3MF.`,
    );
  }

  onProgress?.(15, `Reading ${fileName}...`);

  let group: THREE.Group;
  let isBrepFormat = false;

  if (format === 'STEP' || format === 'IGES' || format === 'BREP') {
    isBrepFormat = true;
    const occtFormat = format.toLowerCase() as 'step' | 'iges' | 'brep';
    const result = await runOcctWorker(occtFormat, buffer, tessellation, onProgress);
    group = buildGroupFromOcctResult(result);
  } else if (format === 'STL') {
    onProgress?.(60, 'Parsing STL mesh...');
    const loader = new STLLoader();
    const geometry = loader.parse(buffer);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x64748b),
      metalness: 0.45,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = fileName.replace(/\.[^.]+$/, '');
    group = new THREE.Group();
    group.name = mesh.name;
    group.add(mesh);
  } else if (format === 'OBJ') {
    onProgress?.(60, 'Parsing OBJ geometry...');
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader();
    group = loader.parse(text);
  } else if (format === 'GLTF' || format === 'GLB') {
    onProgress?.(60, `Parsing ${format} scene...`);
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    loader.setDRACOLoader(dracoLoader);

    group = await new Promise<THREE.Group>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (gltf) => {
          dracoLoader.dispose();
          resolve(gltf.scene);
        },
        (err) => {
          dracoLoader.dispose();
          reject(err instanceof Error ? err : new Error(`Failed to parse ${format} file.`));
        },
      );
    });
  } else {
    // 3MF
    onProgress?.(60, 'Parsing 3MF package...');
    const loader = new ThreeMFLoader();
    group = loader.parse(buffer);
  }

  onProgress?.(92, 'Computing bounds and surface normals...');
  normalizeAndPrepareGroup(group);

  const box = new THREE.Box3().setFromObject(group);
  const size = box.isEmpty() ? new THREE.Vector3(0, 0, 0) : box.getSize(new THREE.Vector3());

  let meshCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;

  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      meshCount += 1;
      const { verts, tris } = countGeometryMetrics(child.geometry);
      vertexCount += verts;
      triangleCount += tris;
    }
  });

  if (meshCount === 0) {
    throw new Error('No 3D solid or mesh geometry found inside this file.');
  }

  const stats: CadModelStats = {
    fileName,
    format,
    fileSizeBytes: buffer.byteLength,
    meshCount,
    vertexCount,
    triangleCount,
    dimensionsMm: {
      x: size.x,
      y: size.y,
      z: size.z,
    },
    diagonalMm: size.length(),
    isBrepFormat,
  };

  const tree = buildPartTree(group);
  onProgress?.(100, 'Ready');

  return {
    group,
    stats,
    tree,
    rawBuffer: buffer,
  };
}

export function exportGroupToBinarySTL(group: THREE.Group, originalFileName: string): void {
  // Count total triangles across visible meshes
  let totalTriangles = 0;
  const meshes: THREE.Mesh[] = [];

  group.updateMatrixWorld(true);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child.visible && child.geometry) {
      meshes.push(child);
      const geom = child.geometry;
      totalTriangles += geom.index
        ? Math.floor(geom.index.count / 3)
        : Math.floor(geom.attributes.position.count / 3);
    }
  });

  const byteLength = 84 + totalTriangles * 50;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const header = 'Exported from Another CAD Viewer';
  for (let i = 0; i < 80; i++) {
    view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0);
  }
  view.setUint32(80, totalTriangles, true);

  let offset = 84;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    const idx = geom.index;
    const matrix = mesh.matrixWorld;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(matrix);

      cb.subVectors(vC, vB);
      ab.subVectors(vA, vB);
      cb.cross(ab).normalize();

      // Normal
      view.setFloat32(offset, cb.x, true);
      view.setFloat32(offset + 4, cb.y, true);
      view.setFloat32(offset + 8, cb.z, true);

      // Vertices
      view.setFloat32(offset + 12, vA.x, true);
      view.setFloat32(offset + 16, vA.y, true);
      view.setFloat32(offset + 20, vA.z, true);

      view.setFloat32(offset + 24, vB.x, true);
      view.setFloat32(offset + 28, vB.y, true);
      view.setFloat32(offset + 32, vB.z, true);

      view.setFloat32(offset + 36, vC.x, true);
      view.setFloat32(offset + 40, vC.y, true);
      view.setFloat32(offset + 44, vC.z, true);

      // Attribute byte count
      view.setUint16(offset + 48, 0, true);
      offset += 50;
    }
  }

  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const baseName = originalFileName.replace(/\.[^.]+$/, '') || 'model';
  link.href = url;
  link.download = `${baseName}.stl`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
