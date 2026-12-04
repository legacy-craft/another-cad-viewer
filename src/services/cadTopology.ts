import * as THREE from 'three';
import type { CadSnapFeature, MeasurementPair, SnapMode } from '@/src/types/cad';

interface BrepRange {
  first: number;
  last: number;
}

interface FaceRegion {
  id: number;
  kind: 'plane' | 'cylinder' | 'curved';
  triIndices: number[];
  area: number;
  centroid: THREE.Vector3;
  normal: THREE.Vector3;
  // Cylinder properties (local space)
  axisOrigin?: THREE.Vector3;
  axisDir?: THREE.Vector3;
  axisSpan?: [number, number];
  radius?: number;
  // Pre-flattened triangle positions (local space) for instant highlight
  highlightPositions: Float32Array;
}

interface EdgeSegment {
  a: THREE.Vector3;
  b: THREE.Vector3;
  dir: THREE.Vector3;
  len: number;
  chainId: number;
}

interface EdgeChain {
  id: number;
  isClosedLoop: boolean;
  isCircular: boolean;
  circleCenter?: THREE.Vector3;
  circleNormal?: THREE.Vector3;
  circleRadius?: number;
  linePoints: Float32Array; // Pairs of vertices (x,y,z, x,y,z, ...)
}

interface MeshTopology {
  regions: FaceRegion[];
  triToRegion: Int32Array;
  segments: EdgeSegment[];
  chains: EdgeChain[];
  corners: THREE.Vector3[];
}

const topologyCache = new WeakMap<THREE.BufferGeometry, MeshTopology>();

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _normalMat = new THREE.Matrix3();
const _localHit = new THREE.Vector3();
const _worldPt = new THREE.Vector3();
const _worldCam = new THREE.Vector3();

function quantKey(v: THREE.Vector3, scale = 1000): string {
  return `${Math.round(v.x * scale)},${Math.round(v.y * scale)},${Math.round(v.z * scale)}`;
}

function getTriVertexIndices(
  index: THREE.BufferAttribute | null,
  triIdx: number,
): [number, number, number] {
  const base = triIdx * 3;
  if (index) {
    return [index.getX(base), index.getX(base + 1), index.getX(base + 2)];
  }
  return [base, base + 1, base + 2];
}

function fitCircle2D(
  points: THREE.Vector3[],
  origin: THREE.Vector3,
  uAxis: THREE.Vector3,
  vAxis: THREE.Vector3,
): { cx: number; cy: number; radius: number; maxRelErr: number } | null {
  const n = points.length;
  if (n < 4) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  let sumXXX = 0;
  let sumYYY = 0;
  let sumXYY = 0;
  let sumXXY = 0;

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    _e1.subVectors(points[i], origin);
    const x = _e1.dot(uAxis);
    const y = _e1.dot(vAxis);
    xs[i] = x;
    ys[i] = y;
    const xx = x * x;
    const yy = y * y;
    sumX += x;
    sumY += y;
    sumXX += xx;
    sumYY += yy;
    sumXY += x * y;
    sumXXX += xx * x;
    sumYYY += yy * y;
    sumXYY += x * yy;
    sumXXY += xx * y;
  }

  const invN = 1 / n;
  const mx = sumX * invN;
  const my = sumY * invN;

  // Center coordinates for numerical stability (Kåsa circle fit)
  const suu = sumXX - n * mx * mx;
  const svv = sumYY - n * my * my;
  const suv = sumXY - n * mx * my;

  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-10) return null;

  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let suuv = 0;
  for (let i = 0; i < n; i++) {
    const u = xs[i] - mx;
    const v = ys[i] - my;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    suuv += u * u * v;
  }

  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + suuv);

  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;

  const cx = mx + uc;
  const cy = my + vc;
  const radius = Math.sqrt(uc * uc + vc * vc + (suu + svv) * invN);
  if (!Number.isFinite(radius) || radius < 0.05) return null;

  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - cx;
    const dy = ys[i] - cy;
    const r = Math.sqrt(dx * dx + dy * dy);
    const err = Math.abs(r - radius);
    if (err > maxErr) maxErr = err;
  }

  return {
    cx,
    cy,
    radius,
    maxRelErr: maxErr / radius,
  };
}

function analyzeFaceRegion(
  id: number,
  triIndices: number[],
  pos: THREE.BufferAttribute,
  index: THREE.BufferAttribute | null,
): FaceRegion {
  const triNormals: THREE.Vector3[] = [];
  const triAreas: number[] = [];
  const areaNormal = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  let totalArea = 0;

  // Cap flattened highlight buffer safely for extreme meshes while keeping normal B-Rep faces complete
  const maxHighlightTris = Math.min(triIndices.length, 25000);
  const highlightPositions = new Float32Array(maxHighlightTris * 9);

  const uniquePts: THREE.Vector3[] = [];
  const seenPtKeys = new Set<string>();

  for (let k = 0; k < triIndices.length; k++) {
    const t = triIndices[k];
    const [i0, i1, i2] = getTriVertexIndices(index, t);

    _v0.fromBufferAttribute(pos, i0);
    _v1.fromBufferAttribute(pos, i1);
    _v2.fromBufferAttribute(pos, i2);

    if (k < maxHighlightTris) {
      const off = k * 9;
      highlightPositions[off] = _v0.x;
      highlightPositions[off + 1] = _v0.y;
      highlightPositions[off + 2] = _v0.z;
      highlightPositions[off + 3] = _v1.x;
      highlightPositions[off + 4] = _v1.y;
      highlightPositions[off + 5] = _v1.z;
      highlightPositions[off + 6] = _v2.x;
      highlightPositions[off + 7] = _v2.y;
      highlightPositions[off + 8] = _v2.z;
    }

    if (uniquePts.length < 400) {
      for (const pt of [_v0, _v1, _v2]) {
        const key = quantKey(pt, 500);
        if (!seenPtKeys.has(key)) {
          seenPtKeys.add(key);
          uniquePts.push(pt.clone());
        }
      }
    }

    _e1.subVectors(_v1, _v0);
    _e2.subVectors(_v2, _v0);
    _n.crossVectors(_e1, _e2);
    const doubleArea = _n.length();
    const area = doubleArea * 0.5;
    if (doubleArea > 1e-12) {
      _n.divideScalar(doubleArea);
    } else {
      _n.set(0, 1, 0);
    }

    triNormals.push(_n.clone());
    triAreas.push(area);
    areaNormal.addScaledVector(_n, area);
    centroid.addScaledVector(_v0, area / 3).addScaledVector(_v1, area / 3).addScaledVector(_v2, area / 3);
    totalArea += area;
  }

  if (totalArea > 1e-12) {
    centroid.divideScalar(totalArea);
  }
  const avgNormal = areaNormal.lengthSq() > 1e-12 ? areaNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);

  // 1. Planarity check
  let minDot = 1;
  for (let i = 0; i < triNormals.length; i++) {
    if (triAreas[i] < 1e-10) continue;
    const d = triNormals[i].dot(avgNormal);
    if (d < minDot) minDot = d;
  }

  if (minDot >= 0.995) {
    return {
      id,
      kind: 'plane',
      triIndices,
      area: totalArea,
      centroid,
      normal: avgNormal,
      highlightPositions,
    };
  }

  // 2. Cylindrical face (hole / boss / shaft) detection
  if (triIndices.length >= 6 && uniquePts.length >= 6) {
    // Pick two maximally separated triangle normals to estimate cylinder axis
    const refN = triNormals[0];
    let bestN: THREE.Vector3 | null = null;
    let bestAbsDot = 1;

    for (let i = 1; i < triNormals.length; i++) {
      const ad = Math.abs(triNormals[i].dot(refN));
      if (ad < bestAbsDot) {
        bestAbsDot = ad;
        bestN = triNormals[i];
      }
    }

    if (bestN && bestAbsDot < 0.96) {
      const candAxis = new THREE.Vector3().crossVectors(refN, bestN);
      if (candAxis.lengthSq() > 1e-8) {
        candAxis.normalize();

        // Verify normals are perpendicular to candidate cylinder axis
        let perpArea = 0;
        for (let i = 0; i < triNormals.length; i++) {
          if (Math.abs(triNormals[i].dot(candAxis)) < 0.08) {
            perpArea += triAreas[i];
          }
        }

        if (totalArea > 0 && perpArea / totalArea >= 0.9) {
          // Orthonormal basis (u, v) perpendicular to candAxis
          const helper = Math.abs(candAxis.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
          const uAxis = new THREE.Vector3().crossVectors(candAxis, helper).normalize();
          const vAxis = new THREE.Vector3().crossVectors(candAxis, uAxis).normalize();

          const fit = fitCircle2D(uniquePts, centroid, uAxis, vAxis);
          if (fit && fit.maxRelErr < 0.035) {
            const axisOrigin = centroid
              .clone()
              .addScaledVector(uAxis, fit.cx)
              .addScaledVector(vAxis, fit.cy);

            let tMin = Infinity;
            let tMax = -Infinity;
            for (const pt of uniquePts) {
              const t = _e1.subVectors(pt, axisOrigin).dot(candAxis);
              if (t < tMin) tMin = t;
              if (t > tMax) tMax = t;
            }

            // Recenter axisOrigin at midpoint of cylinder span
            const tMid = (tMin + tMax) * 0.5;
            axisOrigin.addScaledVector(candAxis, tMid);
            const halfSpan = Math.max((tMax - tMin) * 0.5, fit.radius * 0.6);

            return {
              id,
              kind: 'cylinder',
              triIndices,
              area: totalArea,
              centroid,
              normal: avgNormal,
              axisOrigin,
              axisDir: candAxis,
              axisSpan: [-halfSpan, halfSpan],
              radius: fit.radius,
              highlightPositions,
            };
          }
        }
      }
    }
  }

  return {
    id,
    kind: 'curved',
    triIndices,
    area: totalArea,
    centroid,
    normal: avgNormal,
    highlightPositions,
  };
}

function buildCoplanarRegionsFallback(
  pos: THREE.BufferAttribute,
  index: THREE.BufferAttribute | null,
  triCount: number,
): FaceRegion[] {
  if (triCount === 0) return [];
  // For very dense STL meshes, keep fallback fast by bucketing normals
  if (triCount > 120000) {
    return [];
  }

  const triNormals = new Float32Array(triCount * 3);
  const vertToTris = new Map<string, number[]>();

  for (let t = 0; t < triCount; t++) {
    const [i0, i1, i2] = getTriVertexIndices(index, t);
    _v0.fromBufferAttribute(pos, i0);
    _v1.fromBufferAttribute(pos, i1);
    _v2.fromBufferAttribute(pos, i2);

    _e1.subVectors(_v1, _v0);
    _e2.subVectors(_v2, _v0);
    _n.crossVectors(_e1, _e2);
    const len = _n.length();
    if (len > 1e-12) _n.divideScalar(len);
    else _n.set(0, 1, 0);

    triNormals[t * 3] = _n.x;
    triNormals[t * 3 + 1] = _n.y;
    triNormals[t * 3 + 2] = _n.z;

    for (const pt of [_v0, _v1, _v2]) {
      const key = quantKey(pt, 500);
      let list = vertToTris.get(key);
      if (!list) {
        list = [];
        vertToTris.set(key, list);
      }
      list.push(t);
    }
  }

  const visited = new Uint8Array(triCount);
  const regions: FaceRegion[] = [];
  const queue: number[] = [];

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue;
    visited[start] = 1;
    queue.length = 0;
    queue.push(start);

    const nx = triNormals[start * 3];
    const ny = triNormals[start * 3 + 1];
    const nz = triNormals[start * 3 + 2];

    const regionTris: number[] = [];
    let head = 0;
    while (head < queue.length) {
      const t = queue[head++];
      regionTris.push(t);

      const [i0, i1, i2] = getTriVertexIndices(index, t);
      for (const idx of [i0, i1, i2]) {
        _v0.fromBufferAttribute(pos, idx);
        const neighbors = vertToTris.get(quantKey(_v0, 500));
        if (!neighbors) continue;
        for (const nb of neighbors) {
          if (visited[nb]) continue;
          const dot =
            triNormals[nb * 3] * nx +
            triNormals[nb * 3 + 1] * ny +
            triNormals[nb * 3 + 2] * nz;
          if (dot >= 0.996) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
    }

    regions.push(analyzeFaceRegion(regions.length, regionTris, pos, index));
  }

  return regions;
}

function buildFeatureEdgesAndChains(geometry: THREE.BufferGeometry): {
  segments: EdgeSegment[];
  chains: EdgeChain[];
  corners: THREE.Vector3[];
} {
  const edgesGeom = new THREE.EdgesGeometry(geometry, 25);
  const posAttr = edgesGeom.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 2) {
    edgesGeom.dispose();
    return { segments: [], chains: [], corners: [] };
  }

  const segCount = Math.floor(posAttr.count / 2);
  const rawSegs: Array<{ a: THREE.Vector3; b: THREE.Vector3; dir: THREE.Vector3; len: number }> = [];
  const vertAdj = new Map<string, number[]>();
  const vertCount = new Map<string, { v: THREE.Vector3; count: number }>();

  for (let i = 0; i < segCount; i++) {
    const a = new THREE.Vector3().fromBufferAttribute(posAttr, i * 2);
    const b = new THREE.Vector3().fromBufferAttribute(posAttr, i * 2 + 1);
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-6) continue;
    dir.divideScalar(len);

    const idx = rawSegs.length;
    rawSegs.push({ a, b, dir, len });

    for (const v of [a, b]) {
      const k = quantKey(v, 500);
      let adj = vertAdj.get(k);
      if (!adj) {
        adj = [];
        vertAdj.set(k, adj);
      }
      adj.push(idx);

      const entry = vertCount.get(k);
      if (entry) entry.count += 1;
      else vertCount.set(k, { v: v.clone(), count: 1 });
    }
  }

  edgesGeom.dispose();

  // Group smoothly connected edge segments (captures straight edges AND circular hole rims)
  const segVisited = new Uint8Array(rawSegs.length);
  const segToChain = new Int32Array(rawSegs.length);
  const chains: EdgeChain[] = [];

  for (let i = 0; i < rawSegs.length; i++) {
    if (segVisited[i]) continue;
    segVisited[i] = 1;

    const chainId = chains.length;
    const chainSegs: number[] = [i];
    const queue: number[] = [i];

    while (queue.length > 0) {
      const curIdx = queue.pop()!;
      const cur = rawSegs[curIdx];

      for (const endpoint of [cur.a, cur.b]) {
        const adj = vertAdj.get(quantKey(endpoint, 500));
        if (!adj || adj.length > 2) continue; // Stop chaining at T-junctions/corners (>2 edges)
        for (const nbIdx of adj) {
          if (segVisited[nbIdx]) continue;
          const nb = rawSegs[nbIdx];
          // Smooth continuation check (allows curved circles/arcs, stops at sharp corners < ~42°)
          if (Math.abs(cur.dir.dot(nb.dir)) >= 0.75) {
            segVisited[nbIdx] = 1;
            chainSegs.push(nbIdx);
            queue.push(nbIdx);
          }
        }
      }
    }

    const linePoints = new Float32Array(chainSegs.length * 6);
    const uniqueChainPts: THREE.Vector3[] = [];
    const seenKeys = new Set<string>();
    let endpointDegree1Count = 0;

    for (let s = 0; s < chainSegs.length; s++) {
      const segIdx = chainSegs[s];
      segToChain[segIdx] = chainId;
      const seg = rawSegs[segIdx];
      const off = s * 6;
      linePoints[off] = seg.a.x;
      linePoints[off + 1] = seg.a.y;
      linePoints[off + 2] = seg.a.z;
      linePoints[off + 3] = seg.b.x;
      linePoints[off + 4] = seg.b.y;
      linePoints[off + 5] = seg.b.z;

      for (const v of [seg.a, seg.b]) {
        const k = quantKey(v, 500);
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          uniqueChainPts.push(v);
        }
        if ((vertAdj.get(k)?.length ?? 0) === 1) {
          endpointDegree1Count++;
        }
      }
    }

    // Check if closed circular rim (loop of >= 8 non-collinear segments lying on one plane)
    let isCircular = false;
    let circleCenter: THREE.Vector3 | undefined;
    let circleNormal: THREE.Vector3 | undefined;
    let circleRadius: number | undefined;
    const isClosedLoop = endpointDegree1Count === 0 && chainSegs.length >= 6;

    if (chainSegs.length >= 8 && uniqueChainPts.length >= 8) {
      // Check if points are coplanar
      const p0 = uniqueChainPts[0];
      const pMid = uniqueChainPts[Math.floor(uniqueChainPts.length / 3)];
      const pEnd = uniqueChainPts[Math.floor((uniqueChainPts.length * 2) / 3)];
      const nPlane = new THREE.Vector3()
        .subVectors(pMid, p0)
        .cross(_e1.subVectors(pEnd, p0));
      if (nPlane.lengthSq() > 1e-8) {
        nPlane.normalize();
        let maxPlaneDist = 0;
        for (const pt of uniqueChainPts) {
          const d = Math.abs(_e1.subVectors(pt, p0).dot(nPlane));
          if (d > maxPlaneDist) maxPlaneDist = d;
        }
        if (maxPlaneDist < 0.05) {
          const helper =
            Math.abs(nPlane.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
          const uAxis = new THREE.Vector3().crossVectors(nPlane, helper).normalize();
          const vAxis = new THREE.Vector3().crossVectors(nPlane, uAxis).normalize();
          const fit = fitCircle2D(uniqueChainPts, p0, uAxis, vAxis);
          if (fit && fit.maxRelErr < 0.025) {
            isCircular = true;
            circleRadius = fit.radius;
            circleNormal = nPlane;
            circleCenter = p0
              .clone()
              .addScaledVector(uAxis, fit.cx)
              .addScaledVector(vAxis, fit.cy);
          }
        }
      }
    }

    chains.push({
      id: chainId,
      isClosedLoop,
      isCircular,
      circleCenter,
      circleNormal,
      circleRadius,
      linePoints,
    });
  }

  const segments: EdgeSegment[] = rawSegs.map((s, idx) => ({
    a: s.a,
    b: s.b,
    dir: s.dir,
    len: s.len,
    chainId: segToChain[idx],
  }));

  // Extract true sharp corner vertices (junctions or sharp turns between segments)
  const corners: THREE.Vector3[] = [];
  for (const [k, info] of vertCount.entries()) {
    const adj = vertAdj.get(k);
    if (!adj) continue;
    if (adj.length !== 2) {
      corners.push(info.v);
    } else {
      const s0 = rawSegs[adj[0]];
      const s1 = rawSegs[adj[1]];
      if (Math.abs(s0.dir.dot(s1.dir)) < 0.88) {
        corners.push(info.v);
      }
    }
  }

  return { segments, chains, corners };
}

export function getMeshTopology(mesh: THREE.Mesh): MeshTopology {
  const geom = mesh.geometry;
  const cached = topologyCache.get(geom);
  if (cached) return cached;

  const pos = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
  const index = geom.getIndex();
  const triCount = pos
    ? index
      ? Math.floor(index.count / 3)
      : Math.floor(pos.count / 3)
    : 0;

  let regions: FaceRegion[] = [];
  const triToRegion = new Int32Array(triCount).fill(-1);

  if (pos && triCount > 0) {
    const brepFaces = mesh.userData.brepFaces as BrepRange[] | undefined;
    if (Array.isArray(brepFaces) && brepFaces.length > 0) {
      regions = brepFaces.map((face, regionId) => {
        const tris: number[] = [];
        const first = Math.max(0, face.first);
        const last = Math.min(triCount - 1, face.last);
        for (let t = first; t <= last; t++) {
          tris.push(t);
          triToRegion[t] = regionId;
        }
        return analyzeFaceRegion(regionId, tris, pos, index);
      });
    } else {
      regions = buildCoplanarRegionsFallback(pos, index, triCount);
      for (let r = 0; r < regions.length; r++) {
        for (const t of regions[r].triIndices) {
          triToRegion[t] = r;
        }
      }
    }
  }

  const { segments, chains, corners } = buildFeatureEdgesAndChains(geom);

  const topo: MeshTopology = {
    regions,
    triToRegion,
    segments,
    chains,
    corners,
  };
  topologyCache.set(geom, topo);
  return topo;
}

function transformFlatTriangles(
  localTris: Float32Array,
  matrixWorld: THREE.Matrix4,
): number[] {
  const out = new Array<number>(localTris.length);
  for (let i = 0; i < localTris.length; i += 3) {
    _worldPt.set(localTris[i], localTris[i + 1], localTris[i + 2]).applyMatrix4(matrixWorld);
    out[i] = _worldPt.x;
    out[i + 1] = _worldPt.y;
    out[i + 2] = _worldPt.z;
  }
  return out;
}

function closestPointOnSegment(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  out: THREE.Vector3,
): number {
  _e1.subVectors(b, a);
  const lenSq = _e1.lengthSq();
  if (lenSq < 1e-12) {
    out.copy(a);
    return 0;
  }
  const t = THREE.MathUtils.clamp(_e2.subVectors(p, a).dot(_e1) / lenSq, 0, 1);
  out.copy(a).addScaledVector(_e1, t);
  return t;
}

export function resolveSnapAtHit(
  hit: THREE.Intersection,
  camera: THREE.Camera,
  snapMode: SnapMode,
): CadSnapFeature | null {
  if (!(hit.object instanceof THREE.Mesh)) return null;
  const mesh = hit.object;
  mesh.updateMatrixWorld(true);

  const topo = getMeshTopology(mesh);
  _invMat.copy(mesh.matrixWorld).invert();
  _normalMat.getNormalMatrix(mesh.matrixWorld);
  _localHit.copy(hit.point).applyMatrix4(_invMat);

  camera.getWorldPosition(_worldCam);
  const camDist = Math.max(_worldCam.distanceTo(hit.point), 0.1);
  // Adaptive snap tolerance in local space
  const scaleVec = new THREE.Vector3();
  mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), scaleVec);
  const avgScale = Math.max((scaleVec.x + scaleVec.y + scaleVec.z) / 3, 1e-4);
  const snapTolLocal = (camDist * 0.02) / avgScale;

  const regionId =
    hit.faceIndex != null && hit.faceIndex < topo.triToRegion.length
      ? topo.triToRegion[hit.faceIndex]
      : -1;
  const region = regionId >= 0 ? topo.regions[regionId] : undefined;

  // 1. Find nearest corner vertex
  let bestCorner: THREE.Vector3 | null = null;
  let bestCornerDist = snapTolLocal * 0.8;
  if (snapMode === 'auto' || snapMode === 'vertex') {
    const tol = snapMode === 'vertex' ? snapTolLocal * 2.5 : snapTolLocal * 0.75;
    bestCornerDist = tol;
    for (const c of topo.corners) {
      const d = c.distanceTo(_localHit);
      if (d < bestCornerDist) {
        bestCornerDist = d;
        bestCorner = c;
      }
    }
  }

  // 2. Find nearest edge segment
  let bestSeg: EdgeSegment | null = null;
  let bestSegT = 0;
  const bestSegPt = new THREE.Vector3();
  let bestSegDist = snapMode === 'edge' ? snapTolLocal * 2.5 : snapTolLocal * 0.9;

  if (snapMode === 'auto' || snapMode === 'edge') {
    const tmpPt = new THREE.Vector3();
    for (const seg of topo.segments) {
      const t = closestPointOnSegment(_localHit, seg.a, seg.b, tmpPt);
      const d = tmpPt.distanceTo(_localHit);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestSeg = seg;
        bestSegT = t;
        bestSegPt.copy(tmpPt);
      }
    }
  }

  const makeVertexSnap = (localV: THREE.Vector3): CadSnapFeature => {
    const wp = localV.clone().applyMatrix4(mesh.matrixWorld);
    return {
      kind: 'vertex',
      label: 'Corner Vertex',
      detail: `${mesh.name}`,
      point: [wp.x, wp.y, wp.z],
      meshUuid: mesh.uuid,
    };
  };

  const makeEdgeSnap = (seg: EdgeSegment, tParam: number, localPt: THREE.Vector3): CadSnapFeature => {
    const chain = topo.chains[seg.chainId];
    const isStraightSingle = !chain || (!chain.isCircular && chain.linePoints.length === 6);
    const snapMidpoint = isStraightSingle && Math.abs(tParam - 0.5) < 0.14;
    const finalLocal = snapMidpoint
      ? seg.a.clone().add(seg.b).multiplyScalar(0.5)
      : localPt;

    const wp = finalLocal.clone().applyMatrix4(mesh.matrixWorld);
    const worldDir = seg.dir.clone().transformDirection(mesh.matrixWorld).normalize();
    const linePts = chain
      ? transformFlatTriangles(chain.linePoints, mesh.matrixWorld)
      : transformFlatTriangles(
          new Float32Array([seg.a.x, seg.a.y, seg.a.z, seg.b.x, seg.b.y, seg.b.z]),
          mesh.matrixWorld,
        );

    if (chain?.isCircular && chain.circleRadius) {
      const diam = chain.circleRadius * 2 * avgScale;
      return {
        kind: 'edge',
        label: 'Circular Edge',
        detail: `Ø ${diam.toFixed(2)} mm`,
        point: [wp.x, wp.y, wp.z],
        meshUuid: mesh.uuid,
        diameterMm: diam,
        edgeLinePoints: linePts,
      };
    }

    return {
      kind: snapMidpoint ? 'edge-midpoint' : 'edge',
      label: snapMidpoint ? 'Edge Midpoint' : 'Edge',
      detail: `Length ${(seg.len * avgScale).toFixed(2)} mm`,
      point: [wp.x, wp.y, wp.z],
      meshUuid: mesh.uuid,
      edgeDir: [worldDir.x, worldDir.y, worldDir.z],
      edgeLinePoints: linePts,
    };
  };

  const makeAxisSnap = (reg: FaceRegion): CadSnapFeature | null => {
    if (reg.kind !== 'cylinder' || !reg.axisOrigin || !reg.axisDir || !reg.radius || !reg.axisSpan) {
      return null;
    }
    const worldOrigin = reg.axisOrigin.clone().applyMatrix4(mesh.matrixWorld);
    const worldDir = reg.axisDir.clone().transformDirection(mesh.matrixWorld).normalize();
    const tLocal = _e1.subVectors(_localHit, reg.axisOrigin).dot(reg.axisDir);
    const clampedT = THREE.MathUtils.clamp(tLocal, reg.axisSpan[0], reg.axisSpan[1]);
    const localSnapPt = reg.axisOrigin.clone().addScaledVector(reg.axisDir, clampedT);
    const worldSnapPt = localSnapPt.applyMatrix4(mesh.matrixWorld);
    const diam = reg.radius * 2 * avgScale;

    return {
      kind: 'cylinder-axis',
      label: 'Cylinder Axis',
      detail: `Ø ${diam.toFixed(2)} mm`,
      point: [worldSnapPt.x, worldSnapPt.y, worldSnapPt.z],
      meshUuid: mesh.uuid,
      axisOrigin: [worldOrigin.x, worldOrigin.y, worldOrigin.z],
      axisDir: [worldDir.x, worldDir.y, worldDir.z],
      axisSpan: [reg.axisSpan[0] * avgScale, reg.axisSpan[1] * avgScale],
      diameterMm: diam,
      faceHighlightPositions: transformFlatTriangles(reg.highlightPositions, mesh.matrixWorld),
    };
  };

  const makeFaceSnap = (reg: FaceRegion): CadSnapFeature => {
    const faceTris = transformFlatTriangles(reg.highlightPositions, mesh.matrixWorld);
    if (reg.kind === 'plane') {
      const worldN = reg.normal.clone().applyMatrix3(_normalMat).normalize();
      const worldCenter = reg.centroid.clone().applyMatrix4(mesh.matrixWorld);
      const areaMm2 = reg.area * avgScale * avgScale;
      return {
        kind: 'plane',
        label: 'Planar Face',
        detail: `${areaMm2.toFixed(1)} mm²`,
        point: [hit.point.x, hit.point.y, hit.point.z],
        meshUuid: mesh.uuid,
        planeNormal: [worldN.x, worldN.y, worldN.z],
        planePoint: [worldCenter.x, worldCenter.y, worldCenter.z],
        faceHighlightPositions: faceTris,
      };
    }

    if (reg.kind === 'cylinder' && reg.radius) {
      const diam = reg.radius * 2 * avgScale;
      return {
        kind: 'curved-face',
        label: 'Cylindrical Face',
        detail: `Ø ${diam.toFixed(2)} mm`,
        point: [hit.point.x, hit.point.y, hit.point.z],
        meshUuid: mesh.uuid,
        diameterMm: diam,
        faceHighlightPositions: faceTris,
      };
    }

    return {
      kind: 'curved-face',
      label: 'Surface Face',
      detail: mesh.name,
      point: [hit.point.x, hit.point.y, hit.point.z],
      meshUuid: mesh.uuid,
      faceHighlightPositions: faceTris,
    };
  };

  // Snap Mode Routing
  if (snapMode === 'vertex') {
    return bestCorner ? makeVertexSnap(bestCorner) : makeVertexSnap(_localHit);
  }

  if (snapMode === 'edge') {
    if (bestSeg) return makeEdgeSnap(bestSeg, bestSegT, bestSegPt);
    return null;
  }

  if (snapMode === 'axis') {
    if (region?.kind === 'cylinder') return makeAxisSnap(region);
    // Also allow circular rim center as an axis snap!
    if (bestSeg && topo.chains[bestSeg.chainId]?.isCircular) {
      const ch = topo.chains[bestSeg.chainId];
      if (ch.circleCenter && ch.circleNormal && ch.circleRadius) {
        const wOrigin = ch.circleCenter.clone().applyMatrix4(mesh.matrixWorld);
        const wDir = ch.circleNormal.clone().transformDirection(mesh.matrixWorld).normalize();
        const diam = ch.circleRadius * 2 * avgScale;
        return {
          kind: 'cylinder-axis',
          label: 'Hole Center Axis',
          detail: `Ø ${diam.toFixed(2)} mm`,
          point: [wOrigin.x, wOrigin.y, wOrigin.z],
          meshUuid: mesh.uuid,
          axisOrigin: [wOrigin.x, wOrigin.y, wOrigin.z],
          axisDir: [wDir.x, wDir.y, wDir.z],
          axisSpan: [-diam * 0.5, diam * 0.5],
          diameterMm: diam,
          edgeLinePoints: transformFlatTriangles(ch.linePoints, mesh.matrixWorld),
        };
      }
    }
    return null;
  }

  if (snapMode === 'face') {
    if (region) return makeFaceSnap(region);
    return null;
  }

  // 'auto' mode priority: Vertex -> Edge -> Cylinder Axis -> Planar/Curved Face
  if (bestCorner && bestCornerDist < snapTolLocal * 0.65) {
    return makeVertexSnap(bestCorner);
  }
  if (bestSeg && bestSegDist < snapTolLocal * 0.85) {
    return makeEdgeSnap(bestSeg, bestSegT, bestSegPt);
  }
  if (region?.kind === 'cylinder') {
    const ax = makeAxisSnap(region);
    if (ax) return ax;
  }
  if (region) {
    return makeFaceSnap(region);
  }

  return {
    kind: 'vertex',
    label: 'Surface Point',
    detail: mesh.name,
    point: [hit.point.x, hit.point.y, hit.point.z],
    meshUuid: mesh.uuid,
  };
}

function closestPointsBetweenLines(
  oA: THREE.Vector3,
  dA: THREE.Vector3,
  oB: THREE.Vector3,
  dB: THREE.Vector3,
): { pA: THREE.Vector3; pB: THREE.Vector3; dist: number; parallel: boolean } {
  const r = oA.clone().sub(oB);
  const a = dA.dot(dA);
  const e = dB.dot(dB);
  const f = dB.dot(r);

  const b = dA.dot(dB);
  const c = dA.dot(r);
  const denom = a * e - b * b;

  if (denom < 1e-6) {
    // Parallel lines
    const tB = f / e;
    const pA = oA.clone();
    const pB = oB.clone().addScaledVector(dB, tB);
    return { pA, pB, dist: pA.distanceTo(pB), parallel: true };
  }

  const s = (b * f - c * e) / denom;
  const t = (b * s + f) / e;
  const pA = oA.clone().addScaledVector(dA, s);
  const pB = oB.clone().addScaledVector(dB, t);
  return { pA, pB, dist: pA.distanceTo(pB), parallel: false };
}

export function computeCadMeasurement(a: CadSnapFeature, b: CadSnapFeature): MeasurementPair {
  const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const pA = new THREE.Vector3(...a.point);
  const pB = new THREE.Vector3(...b.point);

  // 1. Plane <-> Plane
  if (a.kind === 'plane' && b.kind === 'plane' && a.planeNormal && b.planeNormal && a.planePoint && b.planePoint) {
    const nA = new THREE.Vector3(...a.planeNormal).normalize();
    const nB = new THREE.Vector3(...b.planeNormal).normalize();
    const dot = Math.abs(nA.dot(nB));
    const angleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(dot, 0, 1)));

    if (dot > 0.998) {
      // Exact perpendicular distance between parallel planes
      const ptB = new THREE.Vector3(...b.planePoint);
      const signedDist = ptB.clone().sub(pA).dot(nA);
      const endPt = pA.clone().addScaledVector(nA, signedDist);
      const dist = Math.abs(signedDist);
      return {
        id,
        start: [pA.x, pA.y, pA.z],
        end: [endPt.x, endPt.y, endPt.z],
        distanceMm: dist,
        kindLabel: 'Plane ↔ Plane (Parallel)',
        deltas: {
          x: Math.abs(endPt.x - pA.x),
          y: Math.abs(endPt.y - pA.y),
          z: Math.abs(endPt.z - pA.z),
        },
        featureA: a,
        featureB: b,
      };
    }

    const dist = pA.distanceTo(pB);
    return {
      id,
      start: [pA.x, pA.y, pA.z],
      end: [pB.x, pB.y, pB.z],
      distanceMm: dist,
      kindLabel: 'Plane ↔ Plane',
      secondaryLabel: `Angle ${angleDeg.toFixed(1)}°`,
      angleDeg,
      deltas: {
        x: Math.abs(pB.x - pA.x),
        y: Math.abs(pB.y - pA.y),
        z: Math.abs(pB.z - pA.z),
      },
      featureA: a,
      featureB: b,
    };
  }

  // 2. Axis <-> Axis
  if (
    a.kind === 'cylinder-axis' &&
    b.kind === 'cylinder-axis' &&
    a.axisOrigin &&
    a.axisDir &&
    b.axisOrigin &&
    b.axisDir
  ) {
    const oA = new THREE.Vector3(...a.axisOrigin);
    const dA = new THREE.Vector3(...a.axisDir).normalize();
    const oB = new THREE.Vector3(...b.axisOrigin);
    const dB = new THREE.Vector3(...b.axisDir).normalize();

    const { pA: cA, pB: cB, dist, parallel } = closestPointsBetweenLines(oA, dA, oB, dB);
    const dot = Math.abs(dA.dot(dB));
    const angleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(dot, 0, 1)));

    return {
      id,
      start: [cA.x, cA.y, cA.z],
      end: [cB.x, cB.y, cB.z],
      distanceMm: dist,
      kindLabel: parallel ? 'Axis ↔ Axis (Parallel)' : 'Axis ↔ Axis',
      secondaryLabel: parallel ? undefined : `Angle ${angleDeg.toFixed(1)}°`,
      angleDeg: parallel ? 0 : angleDeg,
      deltas: {
        x: Math.abs(cB.x - cA.x),
        y: Math.abs(cB.y - cA.y),
        z: Math.abs(cB.z - cA.z),
      },
      featureA: a,
      featureB: b,
    };
  }

  // 3. Axis <-> Plane (or Plane <-> Axis)
  const axisFeat = a.kind === 'cylinder-axis' ? a : b.kind === 'cylinder-axis' ? b : null;
  const planeFeat = a.kind === 'plane' ? a : b.kind === 'plane' ? b : null;
  if (axisFeat?.axisOrigin && axisFeat.axisDir && planeFeat?.planeNormal && planeFeat.planePoint) {
    const o = new THREE.Vector3(...axisFeat.axisOrigin);
    const d = new THREE.Vector3(...axisFeat.axisDir).normalize();
    const n = new THREE.Vector3(...planeFeat.planeNormal).normalize();
    const ptP = new THREE.Vector3(...planeFeat.planePoint);

    const sinAngle = Math.abs(d.dot(n));
    const angleDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(sinAngle, 0, 1)));

    if (sinAngle < 0.04) {
      // Axis parallel to plane -> exact perpendicular distance from axis center to plane
      const signedDist = ptP.clone().sub(o).dot(n);
      const endPt = o.clone().addScaledVector(n, signedDist);
      return {
        id,
        start: [o.x, o.y, o.z],
        end: [endPt.x, endPt.y, endPt.z],
        distanceMm: Math.abs(signedDist),
        kindLabel: 'Axis ↔ Plane (Parallel)',
        deltas: {
          x: Math.abs(endPt.x - o.x),
          y: Math.abs(endPt.y - o.y),
          z: Math.abs(endPt.z - o.z),
        },
        featureA: a,
        featureB: b,
      };
    }

    const dist = pA.distanceTo(pB);
    return {
      id,
      start: [pA.x, pA.y, pA.z],
      end: [pB.x, pB.y, pB.z],
      distanceMm: dist,
      kindLabel: 'Axis ↔ Plane',
      secondaryLabel: `Angle ${angleDeg.toFixed(1)}°`,
      angleDeg,
      deltas: {
        x: Math.abs(pB.x - pA.x),
        y: Math.abs(pB.y - pA.y),
        z: Math.abs(pB.z - pA.z),
      },
      featureA: a,
      featureB: b,
    };
  }

  // 4. Point / Edge <-> Plane (perpendicular projection onto plane)
  if (planeFeat?.planeNormal && planeFeat.planePoint && (a.kind !== 'plane' || b.kind !== 'plane')) {
    const otherPt = a.kind === 'plane' ? pB : pA;
    const n = new THREE.Vector3(...planeFeat.planeNormal).normalize();
    const ptP = new THREE.Vector3(...planeFeat.planePoint);
    const signedDist = ptP.clone().sub(otherPt).dot(n);
    const projOnPlane = otherPt.clone().addScaledVector(n, signedDist);
    const dist = Math.abs(signedDist);

    return {
      id,
      start: [otherPt.x, otherPt.y, otherPt.z],
      end: [projOnPlane.x, projOnPlane.y, projOnPlane.z],
      distanceMm: dist,
      kindLabel: `${a.kind === 'plane' ? b.label : a.label} ↔ Plane (Perp.)`,
      deltas: {
        x: Math.abs(projOnPlane.x - otherPt.x),
        y: Math.abs(projOnPlane.y - otherPt.y),
        z: Math.abs(projOnPlane.z - otherPt.z),
      },
      featureA: a,
      featureB: b,
    };
  }

  // 5. Parallel Straight Edges
  if (a.edgeDir && b.edgeDir) {
    const dA = new THREE.Vector3(...a.edgeDir).normalize();
    const dB = new THREE.Vector3(...b.edgeDir).normalize();
    if (Math.abs(dA.dot(dB)) > 0.998) {
      const { pA: cA, pB: cB, dist } = closestPointsBetweenLines(pA, dA, pB, dB);
      return {
        id,
        start: [cA.x, cA.y, cA.z],
        end: [cB.x, cB.y, cB.z],
        distanceMm: dist,
        kindLabel: 'Edge ↔ Edge (Parallel)',
        deltas: {
          x: Math.abs(cB.x - cA.x),
          y: Math.abs(cB.y - cA.y),
          z: Math.abs(cB.z - cA.z),
        },
        featureA: a,
        featureB: b,
      };
    }
  }

  // 6. Standard Vertex / Edge / Point-to-Point Euclidean distance
  const dist = pA.distanceTo(pB);
  return {
    id,
    start: [pA.x, pA.y, pA.z],
    end: [pB.x, pB.y, pB.z],
    distanceMm: dist,
    kindLabel: `${a.label} ↔ ${b.label}`,
    deltas: {
      x: Math.abs(pB.x - pA.x),
      y: Math.abs(pB.y - pA.y),
      z: Math.abs(pB.z - pA.z),
    },
    featureA: a,
    featureB: b,
  };
}
