import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AlertCircle, Box, FolderOpen, Upload, X } from 'lucide-react';
import { BottomDock } from '@/src/components/BottomDock';
import { CadViewport, type CadViewportHandle } from '@/src/components/CadViewport';
import { InspectorPanel, type InspectorTab } from '@/src/components/InspectorPanel';
import {
  abortCadLoading,
  exportGroupToBinarySTL,
  isBrepExtension,
  parseCadBuffer,
} from '@/src/services/cadLoader';
import { applyCadThemeVars, CAD_THEMES } from '@/src/services/themes';
import { formatScalarFromMm } from '@/src/services/units';
import type {
  CadModelStats,
  CadPartNode,
  CadSnapFeature,
  CameraPreset,
  DisplayUnit,
  InteractionTool,
  MaterialStyle,
  MeasurementPair,
  SectionAxis,
  SnapMode,
  TessellationQuality,
  ThemePaletteId,
} from '@/src/types/cad';

const ACCEPTED_EXTENSIONS = '.step,.stp,.iges,.igs,.brep,.stl,.obj,.gltf,.glb,.3mf';

const PALETTE_STORAGE_KEY = 'cad-viewer-palette';
const UNIT_STORAGE_KEY = 'cad-viewer-unit';

function loadInitialPalette(): ThemePaletteId {
  try {
    const saved = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (saved === 'nordic' || saved === 'arctic' || saved === 'graphite') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return 'nordic';
}

function loadInitialUnit(): DisplayUnit {
  try {
    const saved = window.localStorage.getItem(UNIT_STORAGE_KEY);
    if (saved === 'mm' || saved === 'cm' || saved === 'm' || saved === 'in') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'mm';
}

export default function App() {
  const viewportRef = useRef<CadViewportHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [modelGroup, setModelGroup] = useState<THREE.Group | null>(null);
  const [stats, setStats] = useState<CadModelStats | null>(null);
  const [partTree, setPartTree] = useState<CadPartNode[]>([]);
  const rawBufferRef = useRef<ArrayBuffer | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingElapsedSec, setLoadingElapsedSec] = useState(0);
  const [loadingTitle, setLoadingTitle] = useState('Loading CAD Model');
  const [loadingDesc, setLoadingDesc] = useState('Preparing OpenCascade engine...');
  const [loadingPct, setLoadingPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  useEffect(() => {
    if (!loading) {
      setLoadingElapsedSec(0);
      return;
    }
    setLoadingElapsedSec(0);
    const id = window.setInterval(() => {
      setLoadingElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [loading]);

  // Theme & Viewport State
  const [themePalette, setThemePalette] = useState<ThemePaletteId>(loadInitialPalette);
  const [displayUnit, setDisplayUnit] = useState<DisplayUnit>(loadInitialUnit);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<InspectorTab>('inspector');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [materialStyle, setMaterialStyle] = useState<MaterialStyle>('cad');
  const [overrideColorHex, setOverrideColorHex] = useState<string | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [darkStudio, setDarkStudio] = useState(() => CAD_THEMES[loadInitialPalette()].defaultDarkStudio);
  const [tessellation, setTessellation] = useState<TessellationQuality>('standard');
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [sectionAxis, setSectionAxis] = useState<SectionAxis>('none');
  const [sectionProgress, setSectionProgress] = useState(0.5);
  const [tool, setTool] = useState<InteractionTool>('orbit');
  const [snapMode, setSnapMode] = useState<SnapMode>('auto');
  const [hoverSnap, setHoverSnap] = useState<CadSnapFeature | null>(null);
  const [pendingFeature, setPendingFeature] = useState<CadSnapFeature | null>(null);
  const [selectedMeshUuid, setSelectedMeshUuid] = useState<string | null>(null);
  const [visibilityMap, setVisibilityMap] = useState<Record<string, boolean>>({});
  const [partColorMap, setPartColorMap] = useState<Record<string, string>>({});
  const [measurements, setMeasurements] = useState<MeasurementPair[]>([]);
  const [activeMeasurementId, setActiveMeasurementId] = useState<string | null>(null);

  useEffect(() => {
    applyCadThemeVars(themePalette);
    try {
      window.localStorage.setItem(PALETTE_STORAGE_KEY, themePalette);
    } catch {
      // Ignore storage access errors
    }
  }, [themePalette]);

  useEffect(() => {
    try {
      window.localStorage.setItem(UNIT_STORAGE_KEY, displayUnit);
    } catch {
      // Ignore storage access errors
    }
  }, [displayUnit]);

  const handleThemePaletteChange = useCallback((nextId: ThemePaletteId) => {
    setThemePalette(nextId);
    setDarkStudio(CAD_THEMES[nextId].defaultDarkStudio);
  }, []);

  const loadFromBuffer = useCallback(
    async (
      fileName: string,
      buffer: ArrayBuffer,
      quality: TessellationQuality,
      allowAutoCoarse = false,
    ) => {
      setErrorMsg(null);
      setLoading(true);
      setLoadingTitle(`Loading ${fileName}`);

      const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
      let effectiveQuality = quality;
      if (allowAutoCoarse && quality === 'standard' && isBrepExtension(ext) && buffer.byteLength >= 15 * 1024 * 1024) {
        effectiveQuality = 'coarse';
        setTessellation('coarse');
        const sizeMb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
        setLoadingDesc(`Large B-Rep assembly (${sizeMb} MB) — using Coarse tessellation...`);
      } else {
        setLoadingDesc('Reading geometry buffer...');
      }
      setLoadingPct(10);

      try {
        const loaded = await parseCadBuffer(fileName, buffer, effectiveQuality, (pct, label) => {
          setLoadingPct(pct);
          setLoadingDesc(label);
        });

        rawBufferRef.current = loaded.rawBuffer;

        const initialVisibility: Record<string, boolean> = {};
        loaded.group.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            initialVisibility[child.uuid] = true;
          }
        });

        setModelGroup(loaded.group);
        setStats(loaded.stats);
        setPartTree(loaded.tree);
        setVisibilityMap(initialVisibility);
        setPartColorMap({});
        setSelectedMeshUuid(null);
        setExplodeAmount(0);
        setSectionAxis('none');
        setSectionProgress(0.5);
        setMeasurements([]);
        setActiveMeasurementId(null);
        setPendingFeature(null);
        setHoverSnap(null);
        setTool('orbit');
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to parse CAD file.');
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const handleFile = useCallback(
    async (file: File) => {
      try {
        const buffer = await file.arrayBuffer();
        await loadFromBuffer(file.name, buffer, tessellation, true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to read selected file.');
      }
    },
    [loadFromBuffer, tessellation],
  );

  const loadSampleStep = useCallback(async () => {
    setErrorMsg(null);
    setLoading(true);
    setLoadingTitle('Loading Sample STEP Assembly');
    setLoadingDesc('Fetching AP214 mechanical assembly...');
    setLoadingPct(15);

    try {
      const res = await fetch('/samples/as1-oc-214.stp');
      if (!res.ok) {
        throw new Error(`Failed to fetch sample STEP file (${res.status})`);
      }
      const buffer = await res.arrayBuffer();
      await loadFromBuffer('as1-oc-214.stp', buffer, tessellation);
    } catch (err) {
      setLoading(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load sample STEP file.');
    }
  }, [loadFromBuffer, tessellation]);

  const loadFromUrl = useCallback(
    async (fileUrl: string) => {
      setErrorMsg(null);
      setLoading(true);
      const rawName = decodeURIComponent(fileUrl.split('?')[0].split('/').pop() || 'model.step');
      setLoadingTitle(`Loading ${rawName}`);
      setLoadingDesc('Fetching CAD file...');
      setLoadingPct(15);

      try {
        const parsedUrl = new URL(fileUrl, window.location.origin);
        if (parsedUrl.origin !== window.location.origin) {
          throw new Error('Only same-origin file URLs can be autoloaded.');
        }
        const res = await fetch(parsedUrl.href);
        if (!res.ok) {
          throw new Error(`Failed to fetch CAD file (${res.status})`);
        }
        const buffer = await res.arrayBuffer();
        await loadFromBuffer(rawName, buffer, tessellation, true);
      } catch (err) {
        setLoading(false);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load CAD file from URL.');
      }
    },
    [loadFromBuffer, tessellation],
  );

  useEffect(() => {
    const fileParam = new URLSearchParams(window.location.search).get('file');
    if (fileParam) {
      void loadFromUrl(fileParam);
    } else {
      void loadSampleStep();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTessellationChange = useCallback(
    (quality: TessellationQuality) => {
      setTessellation(quality);
      if (stats?.isBrepFormat && rawBufferRef.current) {
        void loadFromBuffer(stats.fileName, rawBufferRef.current, quality);
      }
    },
    [stats, loadFromBuffer],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      switch (e.key.toLowerCase()) {
        case 'f':
          viewportRef.current?.fitToView();
          break;
        case '1':
          viewportRef.current?.setCameraPreset('iso');
          break;
        case '2':
          viewportRef.current?.setCameraPreset('front');
          break;
        case '3':
          viewportRef.current?.setCameraPreset('top');
          break;
        case '4':
          viewportRef.current?.setCameraPreset('right');
          break;
        case 'w':
          setWireframe((v) => !v);
          break;
        case 'e':
          setShowEdges((v) => !v);
          break;
        case 'm':
          setTool((t) => (t === 'measure' ? 'orbit' : 'measure'));
          break;
        case 'h':
          setDockCollapsed((c) => !c);
          break;
        case 'escape':
          viewportRef.current?.clearPendingMeasurePoint();
          setTool('orbit');
          setSelectedMeshUuid(null);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleToggleMeshesVisibility = useCallback((uuids: string[], visible: boolean) => {
    setVisibilityMap((prev) => {
      const next = { ...prev };
      for (const id of uuids) next[id] = visible;
      return next;
    });
  }, []);

  const handleIsolateMeshes = useCallback((uuids: string[]) => {
    const keepSet = new Set(uuids);
    setVisibilityMap((prev) => {
      const next: Record<string, boolean> = {};
      for (const id of Object.keys(prev)) {
        next[id] = keepSet.has(id);
      }
      return next;
    });
  }, []);

  const handleShowAllParts = useCallback(() => {
    setVisibilityMap((prev) => {
      const next: Record<string, boolean> = {};
      for (const id of Object.keys(prev)) next[id] = true;
      return next;
    });
  }, []);

  const handleSetMeshesColor = useCallback((uuids: string[], hex: string) => {
    setPartColorMap((prev) => {
      const next = { ...prev };
      for (const id of uuids) next[id] = hex;
      return next;
    });
  }, []);

  const handleResetMeshesColor = useCallback((uuids?: string[]) => {
    if (!uuids) {
      setPartColorMap({});
      return;
    }
    setPartColorMap((prev) => {
      const next = { ...prev };
      for (const id of uuids) delete next[id];
      return next;
    });
  }, []);

  const handleAutoColorParts = useCallback(() => {
    const palette = [
      '#5E81AC',
      '#BF616A',
      '#A3BE8C',
      '#EBCB8B',
      '#B48EAD',
      '#88C0D0',
      '#D08770',
      '#4C9A8B',
      '#81A1C1',
      '#C97B63',
      '#7B9E6B',
      '#9C7AA5',
    ];
    const ids = Object.keys(visibilityMap);
    const next: Record<string, string> = {};
    ids.forEach((id, idx) => {
      if (idx < palette.length) {
        next[id] = palette[idx];
      } else {
        const hue = Math.round(((idx * 137.508) % 360));
        const c = new THREE.Color().setHSL(hue / 360, 0.48, 0.56);
        next[id] = '#' + c.getHexString();
      }
    });
    setPartColorMap(next);
  }, [visibilityMap]);

  const handleCycleSectionAxis = useCallback(() => {
    setSectionAxis((prev) => {
      if (prev === 'none') return 'y';
      if (prev === 'y') return 'x';
      if (prev === 'x') return 'z';
      return 'none';
    });
  }, []);

  const handleCameraPreset = (preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
  };

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--cad-canvas)] text-[var(--cad-text-primary)]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFile(file);
      }}
    >
      {/* Top Bar */}
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[var(--cad-border-soft)] bg-[var(--cad-panel)] px-5">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Box className="h-5 w-5 text-[var(--cad-accent)]" />
          <span className="text-base font-bold tracking-tight text-[var(--cad-text-primary)]">
            Another CAD Viewer
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[var(--cad-text-body)]">
          {(['iso', 'front', 'top', 'right'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={!modelGroup}
              onClick={() => handleCameraPreset(preset)}
              className="capitalize hover:text-[var(--cad-text-primary)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              {preset}
            </button>
          ))}
          <button
            type="button"
            disabled={!modelGroup}
            onClick={() => viewportRef.current?.fitToView()}
            className="text-[var(--cad-accent)] hover:text-[var(--cad-text-primary)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
          >
            Fit View
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--cad-accent)] px-4 py-2 text-xs font-semibold text-[var(--cad-accent-fg)] hover:bg-[var(--cad-accent-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Open CAD File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void handleFile(file);
                e.target.value = '';
              }
            }}
          />
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <main className="relative flex-1 min-w-0 h-full overflow-hidden">
          <CadViewport
            ref={viewportRef}
            modelGroup={modelGroup}
            modelFileName={stats?.fileName ?? 'cad-model'}
            themePalette={themePalette}
            displayUnit={displayUnit}
            materialStyle={materialStyle}
            overrideColorHex={overrideColorHex}
            wireframe={wireframe}
            showEdges={showEdges}
            showGrid={showGrid}
            darkStudio={darkStudio}
            explodeAmount={explodeAmount}
            sectionAxis={sectionAxis}
            sectionProgress={sectionProgress}
            tool={tool}
            snapMode={snapMode}
            selectedMeshUuid={selectedMeshUuid}
            visibilityMap={visibilityMap}
            partColorMap={partColorMap}
            measurements={measurements}
            activeMeasurementId={activeMeasurementId}
            onSelectMesh={(uuid) => {
              setSelectedMeshUuid(uuid);
              if (uuid && sidebarOpen) {
                setActiveTab('parts');
              }
            }}
            onHoverSnapChange={setHoverSnap}
            onPendingFeatureChange={setPendingFeature}
            onAddMeasurement={(pair) => {
              setMeasurements((prev) => [...prev, pair]);
              setActiveMeasurementId(pair.id);
            }}
          />

          {stats && !loading && (
            <div className="pointer-events-none absolute top-4 left-4 z-10 flex items-center gap-2 text-xs font-mono text-[var(--cad-text-body)] bg-[var(--cad-panel-95)] border border-[var(--cad-border-soft)] rounded-lg px-3 py-1.5 tabular-nums shadow-sm">
              <span className="font-semibold text-[var(--cad-text-primary)] truncate max-w-[200px]">
                {stats.fileName}
              </span>
              <span className="text-[var(--cad-border)]">·</span>
              <span className="text-[var(--cad-accent)]">{stats.format}</span>
              <span className="text-[var(--cad-border)]">·</span>
              <span>{stats.triangleCount.toLocaleString()} tris</span>
              <span className="hidden sm:inline text-[var(--cad-border)]">·</span>
              <span className="hidden sm:inline">
                {formatScalarFromMm(stats.dimensionsMm.x, displayUnit, displayUnit === 'mm' ? 1 : undefined)}{' '}
                ×{' '}
                {formatScalarFromMm(stats.dimensionsMm.y, displayUnit, displayUnit === 'mm' ? 1 : undefined)}{' '}
                ×{' '}
                {formatScalarFromMm(stats.dimensionsMm.z, displayUnit, displayUnit === 'mm' ? 1 : undefined)}{' '}
                {displayUnit}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="absolute top-4 right-4 z-30 flex max-w-md items-start gap-2.5 rounded-lg border border-[var(--cad-danger)] bg-[var(--cad-panel-95)] px-4 py-3 text-xs text-[var(--cad-text-primary)] shadow-xl">
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--cad-danger)] mt-0.5" />
              <div className="flex-1">{errorMsg}</div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-[var(--cad-text-muted)] hover:text-[var(--cad-text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {!modelGroup && !loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center p-8 bg-[var(--cad-canvas-92)]">
              <div className="w-full max-w-md rounded-xl border border-dashed border-[var(--cad-border)] bg-[var(--cad-panel-95)] p-10 text-center">
                <Upload className="mx-auto h-10 w-10 text-[var(--cad-accent)] mb-4" />
                <h1 className="text-lg font-semibold text-[var(--cad-text-primary)]">
                  Drop a STEP or CAD file
                </h1>
                <p className="mt-1.5 text-xs text-[var(--cad-text-muted)]">
                  Supports STEP (.step, .stp), IGES, BREP, STL, OBJ, GLTF/GLB, and 3MF
                </p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg bg-[var(--cad-accent)] px-4 py-2 text-xs font-semibold text-[var(--cad-accent-fg)] hover:bg-[var(--cad-accent-hover)] transition-colors"
                  >
                    Browse Files
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadSampleStep()}
                    className="rounded-lg border border-[var(--cad-border)] bg-[var(--cad-hover)] px-4 py-2 text-xs font-medium text-[var(--cad-text-primary)] hover:opacity-90 transition-opacity"
                  >
                    Load Sample STEP
                  </button>
                </div>
              </div>
            </div>
          )}

          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center border-2 border-dashed border-[var(--cad-accent)] bg-[var(--cad-canvas-92)]">
              <div className="rounded-xl bg-[var(--cad-panel)] px-6 py-4 text-center border border-[var(--cad-border)]">
                <Upload className="mx-auto h-8 w-8 text-[var(--cad-accent)] mb-2" />
                <p className="text-sm font-semibold text-[var(--cad-text-primary)]">
                  Release to open CAD model
                </p>
                <p className="text-xs text-[var(--cad-text-muted)] mt-0.5">
                  STEP, IGES, BREP, STL, OBJ, GLTF, 3MF
                </p>
              </div>
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[var(--cad-canvas-92)] px-6 text-center">
              <div className="h-10 w-10 rounded-full border-2 border-[var(--cad-border)] border-t-[var(--cad-accent)] animate-spin mb-4" />
              <p className="text-sm font-semibold text-[var(--cad-text-primary)]">{loadingTitle}</p>
              <p className="mt-1 max-w-md text-xs text-[var(--cad-text-muted)]">{loadingDesc}</p>
              <div className="mt-4 h-1.5 w-64 overflow-hidden rounded-full bg-[var(--cad-panel)]">
                <div
                  className="h-full bg-[var(--cad-accent)] transition-all duration-200"
                  style={{ width: `${loadingPct}%` }}
                />
              </div>
              <div className="mt-3 flex items-center gap-3 text-[11px] font-mono text-[var(--cad-text-muted)] tabular-nums">
                <span>Elapsed: {loadingElapsedSec}s</span>
                <button
                  type="button"
                  onClick={() => abortCadLoading()}
                  className="rounded-md border border-[var(--cad-border)] bg-[var(--cad-panel)] px-2.5 py-1 text-[11px] font-sans font-medium text-[var(--cad-text-body)] hover:text-[var(--cad-text-primary)] hover:border-[var(--cad-accent)] transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <BottomDock
            collapsed={dockCollapsed}
            onToggleCollapse={() => setDockCollapsed((c) => !c)}
            hasModel={Boolean(modelGroup)}
            tool={tool}
            onToolChange={setTool}
            snapMode={snapMode}
            onSnapModeChange={setSnapMode}
            hoverSnap={hoverSnap}
            pendingFeature={pendingFeature}
            showEdges={showEdges}
            onToggleEdges={() => setShowEdges((v) => !v)}
            wireframe={wireframe}
            onToggleWireframe={() => setWireframe((v) => !v)}
            materialStyle={materialStyle}
            onToggleXray={() => setMaterialStyle((s) => (s === 'xray' ? 'cad' : 'xray'))}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((v) => !v)}
            sectionAxis={sectionAxis}
            onCycleSectionAxis={handleCycleSectionAxis}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((o) => !o)}
            onLoadSampleStep={() => void loadSampleStep()}
            measurements={measurements}
            onClearMeasurements={() => {
              viewportRef.current?.clearPendingMeasurePoint();
              setMeasurements([]);
              setActiveMeasurementId(null);
            }}
            onCancelPendingMeasure={() => viewportRef.current?.clearPendingMeasurePoint()}
            themePalette={themePalette}
            onThemePaletteChange={handleThemePaletteChange}
            displayUnit={displayUnit}
          />
        </main>

        {sidebarOpen && (
          <InspectorPanel
            stats={stats}
            partTree={partTree}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            themePalette={themePalette}
            onThemePaletteChange={handleThemePaletteChange}
            displayUnit={displayUnit}
            onDisplayUnitChange={setDisplayUnit}
            materialStyle={materialStyle}
            onMaterialStyleChange={setMaterialStyle}
            overrideColorHex={overrideColorHex}
            onOverrideColorChange={setOverrideColorHex}
            wireframe={wireframe}
            onWireframeChange={setWireframe}
            showEdges={showEdges}
            onShowEdgesChange={setShowEdges}
            showGrid={showGrid}
            onShowGridChange={setShowGrid}
            darkStudio={darkStudio}
            onDarkStudioChange={setDarkStudio}
            tessellation={tessellation}
            onTessellationChange={handleTessellationChange}
            explodeAmount={explodeAmount}
            onExplodeAmountChange={setExplodeAmount}
            sectionAxis={sectionAxis}
            onSectionAxisChange={setSectionAxis}
            sectionProgress={sectionProgress}
            onSectionProgressChange={setSectionProgress}
            selectedMeshUuid={selectedMeshUuid}
            onSelectMesh={setSelectedMeshUuid}
            onFocusMesh={(uuid) => viewportRef.current?.focusMesh(uuid)}
            visibilityMap={visibilityMap}
            onToggleMeshesVisibility={handleToggleMeshesVisibility}
            onIsolateMeshes={handleIsolateMeshes}
            onShowAllParts={handleShowAllParts}
            partColorMap={partColorMap}
            onSetMeshesColor={handleSetMeshesColor}
            onResetMeshesColor={handleResetMeshesColor}
            onAutoColorParts={handleAutoColorParts}
            measurements={measurements}
            activeMeasurementId={activeMeasurementId}
            onSelectMeasurement={setActiveMeasurementId}
            onDeleteMeasurement={(id) => {
              setMeasurements((prev) => prev.filter((m) => m.id !== id));
              setActiveMeasurementId((cur) => (cur === id ? null : cur));
            }}
            onExportPng={() => viewportRef.current?.captureScreenshot()}
            onExportStl={() => {
              if (modelGroup && stats) {
                exportGroupToBinarySTL(modelGroup, stats.fileName);
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
