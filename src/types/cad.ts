import type * as THREE from 'three';

export type CadFormat = 'STEP' | 'IGES' | 'BREP' | 'STL' | 'OBJ' | 'GLTF' | 'GLB' | '3MF';

export type MaterialStyle = 'cad' | 'metallic' | 'aluminum' | 'clay' | 'xray' | 'normals';

export type CameraPreset = 'iso' | 'front' | 'back' | 'top' | 'bottom' | 'left' | 'right';

export type TessellationQuality = 'coarse' | 'standard' | 'fine';

export type SectionAxis = 'none' | 'x' | 'y' | 'z';

export type InteractionTool = 'orbit' | 'measure';

export type SnapMode = 'auto' | 'face' | 'edge' | 'axis' | 'vertex';

export type SnapFeatureKind = 'plane' | 'cylinder-axis' | 'curved-face' | 'edge' | 'edge-midpoint' | 'vertex';

export type ThemePaletteId = 'nordic' | 'arctic' | 'graphite';

export type DisplayUnit = 'mm' | 'cm' | 'm' | 'in';

export interface CadPartNode {
  id: string;
  name: string;
  meshUuids: string[];
  visible: boolean;
  children: CadPartNode[];
  vertexCount: number;
  triangleCount: number;
  colorHex?: string;
}

export interface CadModelStats {
  fileName: string;
  format: CadFormat;
  fileSizeBytes: number;
  meshCount: number;
  vertexCount: number;
  triangleCount: number;
  dimensionsMm: {
    x: number;
    y: number;
    z: number;
  };
  diagonalMm: number;
  isBrepFormat: boolean;
}

export interface LoadedCadModel {
  group: THREE.Group;
  stats: CadModelStats;
  tree: CadPartNode[];
  rawBuffer: ArrayBuffer;
}

export interface CadSnapFeature {
  kind: SnapFeatureKind;
  label: string;
  detail?: string;
  point: [number, number, number]; // World-space snapped point
  meshUuid: string;
  // Optional topological geometry in world space for 3D highlighting & exact CAD math
  planeNormal?: [number, number, number];
  planePoint?: [number, number, number];
  axisOrigin?: [number, number, number];
  axisDir?: [number, number, number];
  axisSpan?: [number, number]; // [tMin, tMax] along axisDir from axisOrigin
  diameterMm?: number;
  edgeDir?: [number, number, number];
  edgeLinePoints?: number[]; // Flat xyz pairs for LineSegments highlight
  faceHighlightPositions?: number[]; // Flat xyz triangles for face highlight overlay
}

export interface MeasurementPair {
  id: string;
  start: [number, number, number];
  end: [number, number, number];
  distanceMm: number;
  kindLabel: string;
  secondaryLabel?: string;
  angleDeg?: number;
  deltas: {
    x: number;
    y: number;
    z: number;
  };
  featureA: CadSnapFeature;
  featureB: CadSnapFeature;
}

export interface ProjectedMeasurementLabel {
  id: string;
  x: number;
  y: number;
  text: string;
  visible: boolean;
}
