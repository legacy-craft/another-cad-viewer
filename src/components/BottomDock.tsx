import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Grid3X3,
  Layers,
  MousePointer,
  Palette,
  PanelRight,
  Ruler,
  ScanLine,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CAD_THEME_LIST } from '@/src/services/themes';
import { formatLengthFromMm } from '@/src/services/units';
import type {
  CadSnapFeature,
  DisplayUnit,
  InteractionTool,
  MaterialStyle,
  MeasurementPair,
  SectionAxis,
  SnapMode,
  ThemePaletteId,
} from '@/src/types/cad';

interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  hasModel: boolean;
  tool: InteractionTool;
  onToolChange: (tool: InteractionTool) => void;
  snapMode: SnapMode;
  onSnapModeChange: (mode: SnapMode) => void;
  hoverSnap: CadSnapFeature | null;
  pendingFeature: CadSnapFeature | null;
  showEdges: boolean;
  onToggleEdges: () => void;
  wireframe: boolean;
  onToggleWireframe: () => void;
  materialStyle: MaterialStyle;
  onToggleXray: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  sectionAxis: SectionAxis;
  onCycleSectionAxis: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onLoadSampleStep: () => void;
  measurements: MeasurementPair[];
  onClearMeasurements: () => void;
  onCancelPendingMeasure: () => void;
  themePalette: ThemePaletteId;
  onThemePaletteChange: (id: ThemePaletteId) => void;
  displayUnit: DisplayUnit;
}

const SNAP_OPTIONS: Array<{ id: SnapMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'face', label: 'Face' },
  { id: 'edge', label: 'Edge' },
  { id: 'axis', label: 'Axis' },
  { id: 'vertex', label: 'Vertex' },
];

export function BottomDock({
  collapsed,
  onToggleCollapse,
  hasModel,
  tool,
  onToolChange,
  snapMode,
  onSnapModeChange,
  hoverSnap,
  pendingFeature,
  showEdges,
  onToggleEdges,
  wireframe,
  onToggleWireframe,
  materialStyle,
  onToggleXray,
  showGrid,
  onToggleGrid,
  sectionAxis,
  onCycleSectionAxis,
  sidebarOpen,
  onToggleSidebar,
  onLoadSampleStep,
  measurements,
  onClearMeasurements,
  onCancelPendingMeasure,
  themePalette,
  onThemePaletteChange,
  displayUnit,
}: BottomDockProps) {
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const paletteRef = useRef<HTMLDivElement>(null);
  const latestMeasure = measurements[measurements.length - 1];

  useEffect(() => {
    if (!paletteMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (paletteRef.current && !paletteRef.current.contains(e.target as Node)) {
        setPaletteMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaletteMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [paletteMenuOpen]);

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-4 z-20 flex flex-col items-center px-4 transition-transform duration-200 ease-out ${
        collapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
      }`}
    >
      {/* Measure Snap Filter & Live Feature Readout Strip */}
      {!collapsed && hasModel && (tool === 'measure' || latestMeasure) && (
        <div className="pointer-events-auto mb-2 flex max-w-full flex-wrap items-center justify-center gap-2.5 rounded-lg border border-[var(--cad-border-soft)] bg-[var(--cad-panel-95)] px-3 py-1.5 text-xs text-[var(--cad-text-body)] shadow-lg">
          {tool === 'measure' && (
            <>
              <div className="flex items-center gap-1 rounded-md bg-[var(--cad-inset-85)] p-0.5 border border-[var(--cad-border-soft)]">
                {SNAP_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSnapModeChange(opt.id)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      snapMode === opt.id
                        ? 'bg-[var(--cad-measure-a)] text-[var(--cad-measure-a-fg)]'
                        : 'text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                {pendingFeature ? (
                  <span className="text-[var(--cad-measure-b)] font-medium">
                    From <span className="text-[var(--cad-measure-a)]">{pendingFeature.label}</span> →{' '}
                    {hoverSnap ? (
                      <>
                        {hoverSnap.label}
                        {hoverSnap.detail ? ` (${hoverSnap.detail})` : ''}
                      </>
                    ) : (
                      'Pick 2nd face, edge, axis, or vertex'
                    )}
                  </span>
                ) : hoverSnap ? (
                  <span className="text-[var(--cad-measure-a)] font-medium">
                    {hoverSnap.label}
                    {hoverSnap.detail ? (
                      <span className="text-[var(--cad-text-body)] font-mono"> · {hoverSnap.detail}</span>
                    ) : null}
                  </span>
                ) : (
                  <span className="text-[var(--cad-text-muted)]">
                    Hover a face, edge, hole axis, or corner to snap
                  </span>
                )}
              </div>
            </>
          )}

          {latestMeasure && (
            <div className="flex items-center gap-2 border-l border-[var(--cad-border-soft)] pl-2.5">
              <span className="text-[var(--cad-text-muted)] text-[11px]">
                {latestMeasure.kindLabel}:
              </span>
              <span className="font-mono font-semibold text-[var(--cad-measure-a)] tabular-nums">
                {formatLengthFromMm(latestMeasure.distanceMm, displayUnit)}
              </span>
              {latestMeasure.secondaryLabel && (
                <span className="font-mono text-[11px] text-[var(--cad-measure-b)] tabular-nums">
                  · {latestMeasure.secondaryLabel}
                </span>
              )}
            </div>
          )}

          {measurements.length > 0 && (
            <button
              type="button"
              onClick={onClearMeasurements}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[var(--cad-text-muted)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] transition-colors"
              title="Clear measurements"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
          {tool === 'measure' && (
            <button
              type="button"
              onClick={() => {
                onCancelPendingMeasure();
                onToolChange('orbit');
              }}
              className="rounded p-0.5 text-[var(--cad-text-muted)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)]"
              title="Exit measure mode"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Collapse / Expand tab */}
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto mb-1 inline-flex items-center gap-1.5 rounded-t-md border border-b-0 border-[var(--cad-border-soft)] bg-[var(--cad-panel-95)] px-3 py-1 text-[11px] font-medium text-[var(--cad-text-body)] hover:text-[var(--cad-text-primary)] transition-colors whitespace-nowrap shrink-0"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            Show Controls
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            Hide Controls
          </>
        )}
      </button>

      {/* Main horizontal dock */}
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-[var(--cad-border-soft)] bg-[var(--cad-panel-95)] p-1.5 shadow-2xl">
        <div className="flex items-center gap-1 rounded-lg bg-[var(--cad-inset-85)] p-0.5">
          <button
            type="button"
            disabled={!hasModel}
            onClick={() => onToolChange('orbit')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              tool === 'orbit'
                ? 'bg-[var(--cad-accent)] text-[var(--cad-accent-fg)]'
                : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)]'
            }`}
            title="Orbit & Select Parts"
          >
            <MousePointer className="h-3.5 w-3.5" />
            Select
          </button>
          <button
            type="button"
            disabled={!hasModel}
            onClick={() => onToolChange(tool === 'measure' ? 'orbit' : 'measure')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              tool === 'measure'
                ? 'bg-[var(--cad-measure-a)] text-[var(--cad-measure-a-fg)]'
                : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)]'
            }`}
            title="Measure Faces, Edges, Axes & Vertices (M)"
          >
            <Ruler className="h-3.5 w-3.5" />
            Measure
          </button>
        </div>

        <div className="h-5 w-px bg-[var(--cad-border-soft)] mx-0.5" />

        <button
          type="button"
          disabled={!hasModel}
          onClick={onToggleEdges}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
            showEdges
              ? 'bg-[var(--cad-hover)] text-[var(--cad-accent)] border border-[var(--cad-accent)]'
              : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Toggle CAD Feature Edges (E)"
        >
          <Layers className="h-3.5 w-3.5" />
          Edges
        </button>

        <button
          type="button"
          disabled={!hasModel}
          onClick={onToggleWireframe}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
            wireframe
              ? 'bg-[var(--cad-hover)] text-[var(--cad-accent)] border border-[var(--cad-accent)]'
              : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Toggle Wireframe Overlay (W)"
        >
          Wireframe
        </button>

        <button
          type="button"
          disabled={!hasModel}
          onClick={onToggleXray}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
            materialStyle === 'xray'
              ? 'bg-[var(--cad-hover)] text-[var(--cad-accent)] border border-[var(--cad-accent)]'
              : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Toggle X-Ray Translucent Inspection"
        >
          <Eye className="h-3.5 w-3.5" />
          X-Ray
        </button>

        <button
          type="button"
          disabled={!hasModel}
          onClick={onCycleSectionAxis}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
            sectionAxis !== 'none'
              ? 'bg-[var(--cad-hover)] text-[var(--cad-accent)] border border-[var(--cad-accent)]'
              : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Cycle Cross-Section Cut Plane"
        >
          <ScanLine className="h-3.5 w-3.5" />
          {sectionAxis === 'none' ? 'Section' : `Cut ${sectionAxis.toUpperCase()}`}
        </button>

        <button
          type="button"
          onClick={onToggleGrid}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            showGrid
              ? 'bg-[var(--cad-hover)] text-[var(--cad-text-primary)] border border-[var(--cad-border)]'
              : 'text-[var(--cad-text-muted)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Toggle Floor Grid & Axes"
        >
          <Grid3X3 className="h-3.5 w-3.5" />
          Grid
        </button>

        <div className="h-5 w-px bg-[var(--cad-border-soft)] mx-0.5" />

        <button
          type="button"
          onClick={onLoadSampleStep}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] transition-colors whitespace-nowrap shrink-0"
          title="Load Sample AP214 STEP Assembly"
        >
          <Sparkles className="h-3.5 w-3.5 text-[var(--cad-measure-a)]" />
          Sample STEP
        </button>

        {/* Preset Color Palette Menu */}
        <div ref={paletteRef} className="relative">
          <button
            type="button"
            onClick={() => setPaletteMenuOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              paletteMenuOpen
                ? 'bg-[var(--cad-hover)] text-[var(--cad-accent)] border border-[var(--cad-accent)]'
                : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
            }`}
            title="Switch Color Palette"
          >
            <Palette className="h-3.5 w-3.5" />
            Theme
          </button>

          {paletteMenuOpen && (
            <div className="absolute right-0 bottom-full mb-2 w-56 rounded-xl border border-[var(--cad-border)] bg-[var(--cad-panel)] p-1.5 shadow-2xl">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--cad-text-muted)]">
                Color Palette
              </div>
              <div className="space-y-1">
                {CAD_THEME_LIST.map((theme) => {
                  const active = themePalette === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => {
                        onThemePaletteChange(theme.id);
                        setPaletteMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-[var(--cad-accent-soft)] text-[var(--cad-text-primary)]'
                          : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          <span>{theme.name}</span>
                          {active && <Check className="h-3.5 w-3.5 text-[var(--cad-accent)]" />}
                        </div>
                        <div className="text-[11px] text-[var(--cad-text-muted)] truncate">
                          {theme.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {theme.swatches.map((hex) => (
                          <span
                            key={hex}
                            className="h-3.5 w-3.5 rounded-sm border border-black/25"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleSidebar}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            sidebarOpen
              ? 'bg-[var(--cad-hover)] text-[var(--cad-text-primary)] border border-[var(--cad-border)]'
              : 'text-[var(--cad-text-body)] hover:bg-[var(--cad-hover)] hover:text-[var(--cad-text-primary)] border border-transparent'
          }`}
          title="Toggle Inspector Panel"
        >
          <PanelRight className="h-3.5 w-3.5" />
          Inspector
        </button>
      </div>
    </div>
  );
}
