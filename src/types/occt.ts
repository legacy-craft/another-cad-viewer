export interface OcctBrepFace {
  first: number;
  last: number;
  color?: [number, number, number] | null;
}

export interface OcctMeshData {
  name?: string;
  color?: [number, number, number];
  brep_faces?: OcctBrepFace[];
  attributes: {
    position: { array: number[] | Float32Array; itemSize?: number };
    normal?: { array: number[] | Float32Array; itemSize?: number };
  };
  index?: { array: number[] | Uint32Array };
}

export interface OcctTreeNode {
  name?: string;
  meshes?: number[];
  children?: OcctTreeNode[];
}

export interface OcctImportResult {
  success: boolean;
  root?: OcctTreeNode;
  meshes: OcctMeshData[];
}
