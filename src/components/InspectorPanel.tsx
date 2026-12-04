import { useMemo, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Focus,
  Palette,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { CAD_THEME_LIST } from '@/src/services/themes';
import { DISPLAY_UNITS, formatLengthFromMm, formatScalarFromMm } from '@/src/services/units';
import type {
  CadModelStats,
  CadPartNode,
  DisplayUnit,
  MaterialStyle,
  MeasurementPair,
  SectionAxis,
  TessellationQuality,
  ThemePaletteId,
} from '@/src/types/cad';

export type InspectorTab = 'inspector' | 'appearance' | 'parts';

interface InspectorPanelProps {
  stats: CadModelStats | null;
  partTree: CadPartNode[];
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  themePalette: ThemePaletteId;
  onThemePaletteChange: (id: ThemePaletteId) => void;
  displayUnit: DisplayUnit;
  onDisplayUnitChange: (unit: DisplayUnit) => void;
  materialStyle: MaterialStyle;
  onMaterialStyleChange: (style: MaterialStyle) => void;
  overrideColorHex: string | null;
  onOverrideColorChange: (hex: string | null) => void;
  wireframe: boolean;
  onWireframeChange: (val: boolean) => void;
  showEdges: boolean;
  onShowEdgesChange: (val: boolean) => void;
  showGrid: boolean;
  onShowGridChange: (val: boolean) => void;
  darkStudio: boolean;
  onDarkStudioChange: (val: boolean) => void;
  tessellation: TessellationQuality;
  onTessellationChange: (quality: TessellationQuality) => void;
  explodeAmount: number;
  onExplodeAmountChange: (val: number) => void;
  sectionAxis: SectionAxis;
  onSectionAxisChange: (axis: SectionAxis) => void;
  sectionProgress: number;
  onSectionProgressChange: (val: number) => void;
  selectedMeshUuid: string | null;
  onSelectMesh: (uuid: string | null) => void;
  onFocusMesh: (uuid: string) => void;
  visibilityMap: Record<string, boolean>;
  onToggleMeshesVisibility: (uuids: string[], visible: boolean) => void;
  onIsolateMeshes: (uuids: string[]) => void;
  onShowAllParts: () => void;
  partColorMap: Record<string, string>;
  onSetMeshesColor: (uuids: string[], hex: string) => void;
  onResetMeshesColor: (uuids?: string[]) => void;
  onAutoColorParts: () => void;
  measurements: MeasurementPair[];
  activeMeasurementId: string | null;
  onSelectMeasurement: (id: string) => void;
  onDeleteMeasurement: (id: string) => void;
  onExportPng: () => void;
  onExportStl: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function filterTree(nodes: CadPartNode[], query: string): CadPartNode[] {
  if (!query.trim()) return nodes;
  const q = query.toLowerCase();
  const out: CadPartNode[] = [];
  for (const node of nodes) {
    const matchedChildren = filterTree(node.children, query);
    if (node.name.toLowerCase().includes(q) || matchedChildren.length > 0) {
      out.push({
        ...node,
        children: matchedChildren.length > 0 ? matchedChildren : node.children,
      });
    }
  }
  return out;
}

interface TreeItemProps {
  node: CadPartNode;
  depth: number;
  selectedMeshUuid: string | null;
  visibilityMap: Record<string, boolean>;
  partColorMap: Record<string, string>;
  onSelectMesh: (uuid: string) => void;
  onFocusMesh: (uuid: string) => void;
  onToggleMeshesVisibility: (uuids: string[], visible: boolean) => void;
  onIsolateMeshes: (uuids: string[]) => void;
  onSetMeshesColor: (uuids: string[], hex: string) => void;
  onResetMeshesColor: (uuids: string[]) => void;
}

function PartTreeRow({
  node,
  depth,
  selectedMeshUuid,
  visibilityMap,
  partColorMap,
  onSelectMesh,
  onFocusMesh,
  onToggleMeshesVisibility,
  onIsolateMeshes,
  onSetMeshesColor,
  onResetMeshesColor,
}: TreeItemProps) {
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  const isSelected = node.meshUuids.length === 1 && node.meshUuids[0] === selectedMeshUuid;

  const isVisible = node.meshUuids.some((id) => visibilityMap[id] !== false);
  const customColors = node.meshUuids.map((id) => partColorMap[id]).filter(Boolean);
  const hasCustomColor = customColors.length > 0;
  const swatchHex = customColors[0] || node.colorHex || '#81A1C1';

  return (
    <div>
      <div
        className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition-colors ${
          isSelected
            ? 'bg-[var(--cad-accent-soft)] text-[var(--cad-text-primary)] border border-[var(--cad-accent)]'
            : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] border border-transparent'
        }`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {hasChildren && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="rounded p-0.5 text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)] shrink-0"
              aria-label={expanded ? 'Collapse assembly' : 'Expand assembly'}
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <label
            className="relative inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-black/30 shadow-xs hover:scale-110 transition-transform"
            style={{ backgroundColor: swatchHex }}
            title={
              hasChildren
                ? 'Assign color to entire subassembly'
                : 'Assign custom color to this part'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="color"
              value={swatchHex}
              onChange={(e) => onSetMeshesColor(node.meshUuids, e.target.value)}
              className="sr-only"
              aria-label={`Set color for ${node.name}`}
            />
          </label>

          <button
            type="button"
            onClick={() => {
              if (node.meshUuids[0]) {
                onSelectMesh(node.meshUuids[0]);
              }
            }}
            onDoubleClick={() => {
              if (node.meshUuids[0]) {
                onFocusMesh(node.meshUuids[0]);
              }
            }}
            className="min-w-0 flex-1 truncate text-left font-medium"
            title={`${node.name} (${node.triangleCount.toLocaleString()} tris)`}
          >
            {node.name}
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0 opacity-80 group-hover:opacity-100">
          {hasCustomColor && (
            <button
              type="button"
              onClick={() => onResetMeshesColor(node.meshUuids)}
              className="hidden group-hover:inline-flex rounded p-1 text-[var(--cad-accent)] hover:bg-[var(--cad-panel)]"
              title="Restore original CAD color"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          {node.meshUuids.length === 1 && (
            <button
              type="button"
              onClick={() => onFocusMesh(node.meshUuids[0])}
              className="hidden group-hover:inline-flex rounded p-1 text-[var(--cad-text-muted)] hover:bg-[var(--cad-panel)] hover:text-[var(--cad-text-primary)]"
              title="Focus part"
            >
              <Focus className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onIsolateMeshes(node.meshUuids)}
            className="hidden group-hover:inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--cad-text-muted)] hover:bg-[var(--cad-panel)] hover:text-[var(--cad-text-primary)]"
            title="Isolate part"
          >
            Only
          </button>
          <button
            type="button"
            onClick={() => onToggleMeshesVisibility(node.meshUuids, !isVisible)}
            className="rounded p-1 text-[var(--cad-text-muted)] hover:bg-[var(--cad-panel)] hover:text-[var(--cad-text-primary)]"
            title={isVisible ? 'Hide part' : 'Show part'}
          >
            {isVisible ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 opacity-45" />
            )}
          </button>
        </div>
      </div>

      {hasChildren && expanded && (
        <div className="mt-0.5 space-y-0.5">
          {node.children.map((child) => (
            <PartTreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedMeshUuid={selectedMeshUuid}
              visibilityMap={visibilityMap}
              partColorMap={partColorMap}
              onSelectMesh={onSelectMesh}
              onFocusMesh={onFocusMesh}
              onToggleMeshesVisibility={onToggleMeshesVisibility}
              onIsolateMeshes={onIsolateMeshes}
              onSetMeshesColor={onSetMeshesColor}
              onResetMeshesColor={onResetMeshesColor}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const MATERIAL_OPTIONS: Array<{ id: MaterialStyle; label: string }> = [
  { id: 'cad', label: 'Original CAD' },
  { id: 'metallic', label: 'Metallic' },
  { id: 'aluminum', label: 'Aluminum' },
  { id: 'clay', label: 'Matte Clay' },
  { id: 'xray', label: 'X-Ray' },
  { id: 'normals', label: 'Normals' },
];

export function InspectorPanel({
  stats,
  partTree,
  activeTab,
  onTabChange,
  themePalette,
  onThemePaletteChange,
  displayUnit,
  onDisplayUnitChange,
  materialStyle,
  onMaterialStyleChange,
  overrideColorHex,
  onOverrideColorChange,
  wireframe,
  onWireframeChange,
  showEdges,
  onShowEdgesChange,
  showGrid,
  onShowGridChange,
  darkStudio,
  onDarkStudioChange,
  tessellation,
  onTessellationChange,
  explodeAmount,
  onExplodeAmountChange,
  sectionAxis,
  onSectionAxisChange,
  sectionProgress,
  onSectionProgressChange,
  selectedMeshUuid,
  onSelectMesh,
  onFocusMesh,
  visibilityMap,
  onToggleMeshesVisibility,
  onIsolateMeshes,
  onShowAllParts,
  partColorMap,
  onSetMeshesColor,
  onResetMeshesColor,
  onAutoColorParts,
  measurements,
  activeMeasurementId,
  onSelectMeasurement,
  onDeleteMeasurement,
  onExportPng,
  onExportStl,
}: InspectorPanelProps) {
  const [partFilter, setPartFilter] = useState('');

  const filteredTree = useMemo(() => filterTree(partTree, partFilter), [partTree, partFilter]);
  const hiddenCount = useMemo(
    () => Object.values(visibilityMap).filter((v) => v === false).length,
    [visibilityMap],
  );
  const customColorCount = useMemo(() => Object.keys(partColorMap).length, [partColorMap]);

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-[var(--cad-border-soft)] bg-[var(--cad-panel)] text-[var(--cad-text-primary)] select-none">
      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-[var(--cad-border-soft)] text-xs font-medium">
        {(
          [
            ['inspector', 'Inspector'],
            ['appearance', 'Appearance'],
            ['parts', `Parts${stats ? ` (${stats.meshCount})` : ''}`],
          ] as const
        ).map(([tabId, label]) => (
          <button
            key={tabId}
            type="button"
            onClick={() => onTabChange(tabId)}
            className={`py-3 text-center border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tabId
                ? 'border-[var(--cad-accent)] text-[var(--cad-accent)] bg-[var(--cad-hover)]/45'
                : 'border-transparent text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {!stats && activeTab !== 'appearance' ? (
          <div className="flex flex-col items-center justify-center py-12 text-center text-[var(--cad-text-muted)]">
            <Box className="h-8 w-8 mb-3 opacity-50" />
            <p className="text-sm font-medium text-[var(--cad-text-body)]">No model loaded</p>
            <p className="text-xs text-[var(--cad-text-muted)] mt-1">
              Drop a STEP, IGES, STL, OBJ, GLTF, or 3MF file into the viewport.
            </p>
          </div>
        ) : (
          <>
            {/* INSPECTOR TAB */}
            {activeTab === 'inspector' && stats && (
              <div className="space-y-6">
                <section className="space-y-2.5">
                  <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Model Information</h2>
                  <div className="rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] divide-y divide-[var(--cad-border-soft)] text-xs">
                    <div className="flex items-center justify-between px-3 py-2 gap-3">
                      <span className="text-[var(--cad-text-muted)]">File</span>
                      <span
                        className="font-mono text-[var(--cad-text-primary)] truncate max-w-[165px]"
                        title={stats.fileName}
                      >
                        {stats.fileName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Format & Size</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {stats.format} · {formatBytes(stats.fileSizeBytes)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Bodies / Meshes</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {stats.meshCount.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Vertices</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {stats.vertexCount.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Triangles</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {stats.triangleCount.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">
                      Bounding Dimensions ({displayUnit})
                    </h2>
                    <div className="flex items-center gap-0.5 rounded-md bg-[var(--cad-inset-85)] p-0.5 border border-[var(--cad-border-soft)]">
                      {DISPLAY_UNITS.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => onDisplayUnitChange(u)}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                            displayUnit === u
                              ? 'bg-[var(--cad-accent)] text-[var(--cad-accent-fg)]'
                              : 'text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] divide-y divide-[var(--cad-border-soft)] text-xs">
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Width (X)</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {formatLengthFromMm(stats.dimensionsMm.x, displayUnit)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Height (Y)</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {formatLengthFromMm(stats.dimensionsMm.y, displayUnit)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Depth (Z)</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {formatLengthFromMm(stats.dimensionsMm.z, displayUnit)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2">
                      <span className="text-[var(--cad-text-muted)]">Diagonal</span>
                      <span className="font-mono text-[var(--cad-text-primary)] tabular-nums">
                        {formatLengthFromMm(stats.diagonalMm, displayUnit)}
                      </span>
                    </div>
                  </div>
                </section>

                {/* B-Rep Tessellation Quality */}
                {stats.isBrepFormat && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">
                        STEP Tessellation
                      </h2>
                      <span className="text-[11px] text-[var(--cad-text-muted)]">B-Rep Mesh Density</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--cad-inset-85)] p-1 border border-[var(--cad-border-soft)]">
                      {(['coarse', 'standard', 'fine'] as const).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => onTessellationChange(q)}
                          className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors ${
                            tessellation === q
                              ? 'bg-[var(--cad-accent)] text-[var(--cad-accent-fg)]'
                              : 'text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Section Plane */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Section Cut</h2>
                    {sectionAxis !== 'none' && (
                      <span className="font-mono text-[11px] text-[var(--cad-accent)] tabular-nums">
                        {Math.round(sectionProgress * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--cad-inset-85)] p-1 border border-[var(--cad-border-soft)]">
                    {(['none', 'x', 'y', 'z'] as const).map((axis) => (
                      <button
                        key={axis}
                        type="button"
                        onClick={() => onSectionAxisChange(axis)}
                        className={`rounded-md py-1.5 text-xs font-medium uppercase transition-colors ${
                          sectionAxis === axis
                            ? 'bg-[var(--cad-accent)] text-[var(--cad-accent-fg)]'
                            : 'text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]'
                        }`}
                      >
                        {axis === 'none' ? 'Off' : axis}
                      </button>
                    ))}
                  </div>
                  {sectionAxis !== 'none' && (
                    <input
                      type="range"
                      min={0.02}
                      max={0.98}
                      step={0.01}
                      value={sectionProgress}
                      onChange={(e) => onSectionProgressChange(parseFloat(e.target.value))}
                      className="cad-slider w-full"
                      aria-label="Section plane offset"
                    />
                  )}
                </section>

                {/* Exploded Assembly */}
                {stats.meshCount > 1 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Exploded View</h2>
                      <span className="font-mono text-[11px] text-[var(--cad-text-muted)] tabular-nums">
                        {Math.round(explodeAmount * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={explodeAmount}
                      onChange={(e) => onExplodeAmountChange(parseFloat(e.target.value))}
                      className="cad-slider w-full"
                      aria-label="Explode assembly factor"
                    />
                  </section>
                )}

                {/* Measurements Log */}
                {measurements.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Measurements</h2>
                    <div className="rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] divide-y divide-[var(--cad-border-soft)] text-xs">
                      {measurements.map((m) => {
                        const isActive =
                          m.id === (activeMeasurementId ?? measurements[measurements.length - 1]?.id);
                        return (
                          <div
                            key={m.id}
                            onClick={() => onSelectMeasurement(m.id)}
                            className={`cursor-pointer px-3 py-2.5 space-y-1 transition-colors ${
                              isActive ? 'bg-[var(--cad-accent-soft)]' : 'hover:bg-[var(--cad-hover)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--cad-text-primary)] truncate">
                                {m.kindLabel}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono font-semibold text-[var(--cad-measure-a)] tabular-nums">
                                  {formatLengthFromMm(m.distanceMm, displayUnit)}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteMeasurement(m.id);
                                  }}
                                  className="text-[var(--cad-text-muted)] hover:text-[var(--cad-danger)] transition-colors"
                                  title="Remove measurement"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[var(--cad-text-muted)] tabular-nums">
                              <span>ΔX {formatScalarFromMm(m.deltas.x, displayUnit)}</span>
                              <span>ΔY {formatScalarFromMm(m.deltas.y, displayUnit)}</span>
                              <span>ΔZ {formatScalarFromMm(m.deltas.z, displayUnit)}</span>
                              {m.secondaryLabel && (
                                <span className="text-[var(--cad-measure-b)]">· {m.secondaryLabel}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Export Actions */}
                <section className="space-y-2.5 pt-2 border-t border-[var(--cad-border-soft)]">
                  <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Export</h2>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onExportPng}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--cad-border)] bg-[var(--cad-hover)] px-3 py-2 text-xs font-medium text-[var(--cad-text-primary)] hover:opacity-90 transition-opacity"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Save PNG
                    </button>
                    <button
                      type="button"
                      onClick={onExportStl}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--cad-border)] bg-[var(--cad-hover)] px-3 py-2 text-xs font-medium text-[var(--cad-text-primary)] hover:opacity-90 transition-opacity"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export STL
                    </button>
                  </div>
                </section>
              </div>
            )}

            {/* APPEARANCE TAB */}
            {activeTab === 'appearance' && (
              <div className="space-y-6">
                <section className="space-y-2.5">
                  <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Color Palette</h2>
                  <div className="space-y-2">
                    {CAD_THEME_LIST.map((theme) => {
                      const active = themePalette === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => onThemePaletteChange(theme.id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                            active
                              ? 'border-[var(--cad-accent)] bg-[var(--cad-accent-soft)]'
                              : 'border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] hover:bg-[var(--cad-hover)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--cad-text-primary)]">
                              <span>{theme.name}</span>
                              {active && <Check className="h-3.5 w-3.5 text-[var(--cad-accent)]" />}
                            </div>
                            <div className="text-[11px] text-[var(--cad-text-muted)]">
                              {theme.subtitle}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {theme.swatches.map((hex) => (
                              <span
                                key={hex}
                                className="h-4 w-4 rounded-sm border border-black/25"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Material Finish</h2>
                  <div className="grid grid-cols-2 gap-2">
                    {MATERIAL_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onMaterialStyleChange(opt.id)}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                          materialStyle === opt.id
                            ? 'border-[var(--cad-accent)] bg-[var(--cad-accent)] text-[var(--cad-accent-fg)]'
                            : 'border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Color Override</h2>
                    {overrideColorHex && (
                      <button
                        type="button"
                        onClick={() => onOverrideColorChange(null)}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--cad-accent)] hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore CAD
                      </button>
                    )}
                  </div>
                  <label className="flex items-center gap-3 rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] p-3 cursor-pointer">
                    <input
                      type="color"
                      value={overrideColorHex ?? '#81A1C1'}
                      onChange={(e) => onOverrideColorChange(e.target.value)}
                      className="h-9 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[var(--cad-text-primary)]">
                        {overrideColorHex ? 'Global Tint Active' : 'Using Original / Per-Part Colors'}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--cad-text-muted)] uppercase">
                        {overrideColorHex ?? 'Multi-Part Palette'}
                      </div>
                    </div>
                  </label>
                </section>

                <section className="space-y-2">
                  <h2 className="text-xs font-semibold text-[var(--cad-text-body)]">Viewport Display</h2>
                  <div className="space-y-2">
                    {[
                      {
                        label: 'CAD Feature Edges',
                        checked: showEdges,
                        onChange: onShowEdgesChange,
                      },
                      {
                        label: 'Wireframe Overlay',
                        checked: wireframe,
                        onChange: onWireframeChange,
                      },
                      {
                        label: 'Ground Grid & Axes',
                        checked: showGrid,
                        onChange: onShowGridChange,
                      },
                      {
                        label: 'Dark Studio Backdrop',
                        checked: darkStudio,
                        onChange: onDarkStudioChange,
                      },
                    ].map((item) => (
                      <label
                        key={item.label}
                        className="flex items-center justify-between rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] px-3 py-2.5 cursor-pointer hover:bg-[var(--cad-hover)] transition-colors"
                      >
                        <span className="text-xs font-medium text-[var(--cad-text-primary)]">
                          {item.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={item.checked}
                          onChange={(e) => item.onChange(e.target.checked)}
                          className="h-4 w-4 rounded border-[var(--cad-border)] accent-[var(--cad-accent)]"
                        />
                      </label>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* PARTS TREE TAB */}
            {activeTab === 'parts' && stats && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--cad-text-muted)]" />
                    <input
                      type="text"
                      value={partFilter}
                      onChange={(e) => setPartFilter(e.target.value)}
                      placeholder="Filter parts..."
                      className="w-full rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] py-1.5 pl-8 pr-3 text-xs text-[var(--cad-text-primary)] placeholder:text-[var(--cad-text-muted)] focus:border-[var(--cad-accent)] focus:outline-none"
                    />
                  </div>
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={onShowAllParts}
                      className="rounded-lg border border-[var(--cad-border)] bg-[var(--cad-hover)] px-2.5 py-1.5 text-xs font-medium text-[var(--cad-text-primary)] hover:opacity-90 whitespace-nowrap"
                    >
                      Show All
                    </button>
                  )}
                </div>

                {(stats.meshCount > 1 || customColorCount > 0) && (
                  <div className="flex items-center gap-2">
                    {stats.meshCount > 1 && (
                      <button
                        type="button"
                        onClick={onAutoColorParts}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] transition-colors"
                      >
                        <Palette className="h-3.5 w-3.5 text-[var(--cad-accent)]" />
                        Auto-Color Parts
                      </button>
                    )}
                    {customColorCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onResetMeshesColor()}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--cad-accent)] hover:bg-[var(--cad-hover)] transition-colors"
                        title="Restore original CAD colors for all parts"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset Colors
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-0.5 rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-inset-85)] p-1.5">
                  {filteredTree.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--cad-text-muted)]">
                      No matching parts
                    </p>
                  ) : (
                    filteredTree.map((node) => (
                      <PartTreeRow
                        key={node.id}
                        node={node}
                        depth={0}
                        selectedMeshUuid={selectedMeshUuid}
                        visibilityMap={visibilityMap}
                        partColorMap={partColorMap}
                        onSelectMesh={onSelectMesh}
                        onFocusMesh={onFocusMesh}
                        onToggleMeshesVisibility={onToggleMeshesVisibility}
                        onIsolateMeshes={onIsolateMeshes}
                        onSetMeshesColor={onSetMeshesColor}
                        onResetMeshesColor={onResetMeshesColor}
                      />
                    ))
                  )}
                </div>
                <p className="text-[11px] text-[var(--cad-text-muted)]">
                  Click any color swatch to recolor a part or subassembly. Double-click a name to focus.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
