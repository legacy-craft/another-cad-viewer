import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { computeCadMeasurement, resolveSnapAtHit } from '@/src/services/cadTopology';
import { CAD_THEMES } from '@/src/services/themes';
import { formatLengthFromMm } from '@/src/services/units';
import type {
  CadSnapFeature,
  CameraPreset,
  DisplayUnit,
  InteractionTool,
  MaterialStyle,
  MeasurementPair,
  ProjectedMeasurementLabel,
  SectionAxis,
  SnapMode,
  ThemePaletteId,
} from '@/src/types/cad';

export interface CadViewportHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  fitToView: () => void;
  focusMesh: (uuid: string) => void;
  captureScreenshot: () => void;
  clearPendingMeasurePoint: () => void;
}

interface CadViewportProps {
  modelGroup: THREE.Group | null;
  modelFileName: string;
  themePalette: ThemePaletteId;
  displayUnit: DisplayUnit;
  materialStyle: MaterialStyle;
  overrideColorHex: string | null;
  wireframe: boolean;
  showEdges: boolean;
  showGrid: boolean;
  darkStudio: boolean;
  explodeAmount: number;
  sectionAxis: SectionAxis;
  sectionProgress: number;
  tool: InteractionTool;
  snapMode: SnapMode;
  selectedMeshUuid: string | null;
  visibilityMap: Record<string, boolean>;
  partColorMap: Record<string, string>;
  measurements: MeasurementPair[];
  activeMeasurementId: string | null;
  onSelectMesh: (uuid: string | null) => void;
  onHoverSnapChange: (snap: CadSnapFeature | null) => void;
  onPendingFeatureChange: (feat: CadSnapFeature | null) => void;
  onAddMeasurement: (pair: MeasurementPair) => void;
}

// Reusable math scratch objects (zero GC inside frame loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();
const _mouse = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function disposeObjectResources(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (
      child instanceof THREE.Mesh ||
      child instanceof THREE.LineSegments ||
      child instanceof THREE.Line
    ) {
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m && typeof m.dispose === 'function') {
          m.dispose();
        }
      }
    }
  });
}

function buildFeatureOverlayGroup(
  feature: CadSnapFeature,
  colorHex: number,
  diag: number,
  isHover: boolean,
): THREE.Group {
  const grp = new THREE.Group();
  const pinRadius = Math.max(diag * 0.0085, 0.22);

  // 1. Face Highlight Overlay
  if (feature.faceHighlightPositions && feature.faceHighlightPositions.length >= 9) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(feature.faceHighlightPositions, 3),
    );
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isHover ? 0.32 : 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const overlay = new THREE.Mesh(geom, mat);
    overlay.renderOrder = 992;
    overlay.raycast = () => {};
    grp.add(overlay);
  }

  // 2. Edge / Loop Highlight
  if (feature.edgeLinePoints && feature.edgeLinePoints.length >= 6) {
    const edgeGeom = new THREE.BufferGeometry();
    edgeGeom.setAttribute('position', new THREE.Float32BufferAttribute(feature.edgeLinePoints, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: colorHex,
      depthTest: false,
      transparent: true,
      opacity: 0.96,
    });
    const edgeLines = new THREE.LineSegments(edgeGeom, edgeMat);
    edgeLines.renderOrder = 996;
    edgeLines.raycast = () => {};
    grp.add(edgeLines);
  }

  // 3. Cylinder / Hole Axis Centerline
  if (feature.axisOrigin && feature.axisDir) {
    const origin = new THREE.Vector3(...feature.axisOrigin);
    const dir = new THREE.Vector3(...feature.axisDir).normalize();
    const spanMin = feature.axisSpan?.[0] ?? -diag * 0.15;
    const spanMax = feature.axisSpan?.[1] ?? diag * 0.15;
    const pad = Math.max((spanMax - spanMin) * 0.3, diag * 0.06);

    const a0 = origin.clone().addScaledVector(dir, spanMin - pad);
    const a1 = origin.clone().addScaledVector(dir, spanMax + pad);
    const axisGeom = new THREE.BufferGeometry().setFromPoints([a0, a1]);
    const axisMat = new THREE.LineDashedMaterial({
      color: colorHex,
      dashSize: Math.max(diag * 0.025, 0.8),
      gapSize: Math.max(diag * 0.014, 0.45),
      depthTest: false,
    });
    const axisLine = new THREE.Line(axisGeom, axisMat);
    axisLine.computeLineDistances();
    axisLine.renderOrder = 997;
    axisLine.raycast = () => {};
    grp.add(axisLine);
  }

  // 4. Plane Normal Stem (helps visually orient the highlighted plane)
  if (feature.kind === 'plane' && feature.planeNormal) {
    const pt = new THREE.Vector3(...feature.point);
    const n = new THREE.Vector3(...feature.planeNormal).normalize();
    const stemEnd = pt.clone().addScaledVector(n, Math.max(diag * 0.06, 2));
    const stemGeom = new THREE.BufferGeometry().setFromPoints([pt, stemEnd]);
    const stemMat = new THREE.LineBasicMaterial({
      color: colorHex,
      depthTest: false,
      transparent: true,
      opacity: 0.85,
    });
    const stem = new THREE.Line(stemGeom, stemMat);
    stem.renderOrder = 997;
    stem.raycast = () => {};
    grp.add(stem);
  }

  // 5. Snap Anchor Pin
  const pinGeom = new THREE.SphereGeometry(
    feature.kind === 'vertex' || feature.kind === 'edge-midpoint' ? pinRadius * 1.25 : pinRadius,
    14,
    14,
  );
  const pinMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
  const pin = new THREE.Mesh(pinGeom, pinMat);
  pin.position.set(feature.point[0], feature.point[1], feature.point[2]);
  pin.renderOrder = 999;
  pin.raycast = () => {};
  grp.add(pin);

  return grp;
}

export const CadViewport = forwardRef<CadViewportHandle, CadViewportProps>(function CadViewport(
  {
    modelGroup,
    modelFileName,
    themePalette,
    displayUnit,
    materialStyle,
    overrideColorHex,
    wireframe,
    showEdges,
    showGrid,
    darkStudio,
    explodeAmount,
    sectionAxis,
    sectionProgress,
    tool,
    snapMode,
    selectedMeshUuid,
    visibilityMap,
    partColorMap,
    measurements,
    activeMeasurementId,
    onSelectMesh,
    onHoverSnapChange,
    onPendingFeatureChange,
    onAddMeasurement,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [contextLost, setContextLost] = useState(false);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedMeasurementLabel[]>([]);

  const propsRef = useRef({
    modelFileName,
    themePalette,
    displayUnit,
    materialStyle,
    overrideColorHex,
    wireframe,
    showEdges,
    showGrid,
    darkStudio,
    explodeAmount,
    sectionAxis,
    sectionProgress,
    tool,
    snapMode,
    selectedMeshUuid,
    partColorMap,
    measurements,
    activeMeasurementId,
    onSelectMesh,
    onHoverSnapChange,
    onPendingFeatureChange,
    onAddMeasurement,
  });
  propsRef.current = {
    modelFileName,
    themePalette,
    displayUnit,
    materialStyle,
    overrideColorHex,
    wireframe,
    showEdges,
    showGrid,
    darkStudio,
    explodeAmount,
    sectionAxis,
    sectionProgress,
    tool,
    snapMode,
    selectedMeshUuid,
    partColorMap,
    measurements,
    activeMeasurementId,
    onSelectMesh,
    onHoverSnapChange,
    onPendingFeatureChange,
    onAddMeasurement,
  };

  const engineRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    isSoftwareGl: boolean;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.HemisphereLight;
    rimLight: THREE.DirectionalLight;
    gridGroup: THREE.Group;
    gridSpan: number;
    maxDim: number;
    modelHolder: THREE.Group;
    hoverHolder: THREE.Group;
    pendingHolder: THREE.Group;
    measureHolder: THREE.Group;
    sectionPlaneHelper: THREE.LineSegments | null;
    clippingPlane: THREE.Plane;
    modelDiag: number;
    modelCenter: THREE.Vector3;
    modelBounds: THREE.Box3;
    camTargetGoal: THREE.Vector3 | null;
    camPosGoal: THREE.Vector3 | null;
    explodeCurrent: number;
    explodeGoal: number;
    pendingFeature: CadSnapFeature | null;
    lastHoverSnap: CadSnapFeature | null;
    requestRender: () => void;
    fitBox: (box: THREE.Box3, preset?: CameraPreset, immediate?: boolean) => void;
    applyMaterials: () => void;
    rebuildGrid: () => void;
    updateProjectedLabels: () => void;
  } | null>(null);

  // Initialize Three.js WebGL context once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const initPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
    const scene = new THREE.Scene();
    const bgHex = propsRef.current.darkStudio ? initPalette.darkBg : initPalette.lightBg;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.00022);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 10000);
    camera.position.set(140, 105, 140);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const fillLight = new THREE.HemisphereLight(0xd8dee9, 0x2e3440, 0.78);
    scene.add(fillLight);

    const keyLight = new THREE.DirectionalLight(0xfbf6ee, 1.48);
    keyLight.position.set(180, 260, 180);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x88c0d0, 0.65);
    rimLight.position.set(-180, 110, -180);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.minDistance = 0.05;

    const gridGroup = new THREE.Group();
    scene.add(gridGroup);

    const modelHolder = new THREE.Group();
    scene.add(modelHolder);

    const hoverHolder = new THREE.Group();
    scene.add(hoverHolder);

    const pendingHolder = new THREE.Group();
    scene.add(pendingHolder);

    const measureHolder = new THREE.Group();
    scene.add(measureHolder);

    const clippingPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let disposed = false;

    const updateProjectedLabels = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const list = propsRef.current.measurements;
      if (list.length === 0) {
        setProjectedLabels((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      const w = container.clientWidth;
      const h = container.clientHeight;
      const next: ProjectedMeasurementLabel[] = list.map((m) => {
        _vecA.set(m.start[0], m.start[1], m.start[2]);
        _vecB.set(m.end[0], m.end[1], m.end[2]);
        _proj.copy(_vecA).add(_vecB).multiplyScalar(0.5);
        _proj.project(camera);

        const visible = _proj.z >= -1 && _proj.z <= 1;
        const x = ((_proj.x + 1) * 0.5) * w;
        const y = ((-_proj.y + 1) * 0.5) * h;
        const unit = propsRef.current.displayUnit;
        const primary = formatLengthFromMm(m.distanceMm, unit);
        const text = m.secondaryLabel ? `${primary} · ${m.secondaryLabel}` : primary;

        return { id: m.id, x, y, text, visible };
      });
      setProjectedLabels(next);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) return;
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min((now - lastTime) / 1000, 0.1);
        lastTime = now;

        const eng = engineRef.current;
        let needsAnotherFrame = false;

        if (eng) {
          if (eng.camPosGoal && eng.camTargetGoal) {
            if (isSoftwareGl) {
              camera.position.copy(eng.camPosGoal);
              controls.target.copy(eng.camTargetGoal);
              eng.camPosGoal = null;
              eng.camTargetGoal = null;
            } else {
              const lambda = 12;
              camera.position.x = THREE.MathUtils.damp(camera.position.x, eng.camPosGoal.x, lambda, dt);
              camera.position.y = THREE.MathUtils.damp(camera.position.y, eng.camPosGoal.y, lambda, dt);
              camera.position.z = THREE.MathUtils.damp(camera.position.z, eng.camPosGoal.z, lambda, dt);

              controls.target.x = THREE.MathUtils.damp(controls.target.x, eng.camTargetGoal.x, lambda, dt);
              controls.target.y = THREE.MathUtils.damp(controls.target.y, eng.camTargetGoal.y, lambda, dt);
              controls.target.z = THREE.MathUtils.damp(controls.target.z, eng.camTargetGoal.z, lambda, dt);

              const posDist = camera.position.distanceTo(eng.camPosGoal);
              const tgtDist = controls.target.distanceTo(eng.camTargetGoal);
              const eps = Math.max(eng.modelDiag * 0.001, 0.001);
              if (posDist < eps && tgtDist < eps) {
                camera.position.copy(eng.camPosGoal);
                controls.target.copy(eng.camTargetGoal);
                eng.camPosGoal = null;
                eng.camTargetGoal = null;
              } else {
                needsAnotherFrame = true;
              }
            }
          }

          if (Math.abs(eng.explodeCurrent - eng.explodeGoal) > 0.0005) {
            eng.explodeCurrent = isSoftwareGl
              ? eng.explodeGoal
              : THREE.MathUtils.damp(eng.explodeCurrent, eng.explodeGoal, 11, dt);
            if (Math.abs(eng.explodeCurrent - eng.explodeGoal) <= 0.0005) {
              eng.explodeCurrent = eng.explodeGoal;
            } else {
              needsAnotherFrame = true;
            }

            const explodeDist = eng.explodeCurrent * Math.max(eng.modelDiag, 1) * 0.65;
            eng.modelHolder.traverse((child) => {
              if (child instanceof THREE.Mesh && child.userData.basePosition && child.userData.explodeDir) {
                const basePos = child.userData.basePosition as THREE.Vector3;
                const dir = child.userData.explodeDir as THREE.Vector3;
                child.position.copy(basePos).addScaledVector(dir, explodeDist);
              }
            });
          }
        }

        const controlsChanged = controls.update();
        if (controlsChanged) {
          needsAnotherFrame = true;
        }

        renderer.render(scene, camera);
        updateProjectedLabels();

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnotherFrame) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };

    const fitBox = (box: THREE.Box3, preset: CameraPreset = 'iso', immediate = false) => {
      if (box.isEmpty()) return;
      box.getCenter(_center);
      box.getSize(_size);
      const maxDim = Math.max(_size.x, _size.y, _size.z, 0.1);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.65;

      const offset = new THREE.Vector3();
      switch (preset) {
        case 'front':
          offset.set(0, 0, dist);
          break;
        case 'back':
          offset.set(0, 0, -dist);
          break;
        case 'top':
          offset.set(0, dist, 0.001);
          break;
        case 'bottom':
          offset.set(0, -dist, 0.001);
          break;
        case 'right':
          offset.set(dist, 0, 0);
          break;
        case 'left':
          offset.set(-dist, 0, 0);
          break;
        case 'iso':
        default:
          offset.set(dist * 0.68, dist * 0.52, dist * 0.68);
          break;
      }

      const goalTarget = _center.clone();
      const goalPos = _center.clone().add(offset);

      camera.near = Math.max(maxDim * 0.001, 0.01);
      camera.far = Math.max(maxDim * 80, 2000);
      camera.updateProjectionMatrix();

      controls.maxDistance = Math.max(maxDim * 25, 500);
      controls.minDistance = Math.max(maxDim * 0.02, 0.01);

      const eng = engineRef.current;
      if (!eng) return;

      if (immediate || isSoftwareGl) {
        eng.camPosGoal = null;
        eng.camTargetGoal = null;
        camera.position.copy(goalPos);
        controls.target.copy(goalTarget);
        controls.update();
      } else {
        eng.camTargetGoal = goalTarget;
        eng.camPosGoal = goalPos;
      }
      requestRender();
    };

    const applyMaterials = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const {
        materialStyle: style,
        overrideColorHex: customHex,
        partColorMap: customPartColors,
        wireframe: isWireframe,
        showEdges: edgesVisible,
        selectedMeshUuid: selectedId,
        sectionAxis: axis,
      } = propsRef.current;

      const activeClips = axis === 'none' ? [] : [eng.clippingPlane];

      eng.modelHolder.traverse((child) => {
        if (child instanceof THREE.LineSegments && child.userData.isCadEdge) {
          child.visible = edgesVisible && style !== 'xray';
          return;
        }

        if (!(child instanceof THREE.Mesh)) return;

        const isSelected = selectedId !== null && child.uuid === selectedId;
        const vpPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
        const cadColors: THREE.Color[] = Array.isArray(child.userData.cadColors)
          ? child.userData.cadColors
          : [new THREE.Color(0x81a1c1)];
        const meshCustomHex = customPartColors[child.uuid] ?? customHex;

        const makeMatForColor = (cadColor: THREE.Color): THREE.Material => {
          const effectiveColor = meshCustomHex ? new THREE.Color(meshCustomHex) : cadColor;
          const emissive = isSelected
            ? new THREE.Color(vpPalette.selectedEmissive)
            : new THREE.Color(0x000000);
          const emissiveIntensity = isSelected ? 0.32 : 0;

          switch (style) {
            case 'normals':
              return new THREE.MeshNormalMaterial({
                wireframe: isWireframe,
                side: THREE.DoubleSide,
                clippingPlanes: activeClips,
              });
            case 'xray':
              return new THREE.MeshPhysicalMaterial({
                color: meshCustomHex ? effectiveColor : new THREE.Color(vpPalette.xrayHex),
                metalness: 0.1,
                roughness: 0.25,
                transparent: true,
                opacity: isSelected ? 0.65 : 0.26,
                depthWrite: false,
                side: THREE.DoubleSide,
                wireframe: isWireframe,
                emissive,
                emissiveIntensity,
                clippingPlanes: activeClips,
              });
            case 'clay':
              return new THREE.MeshStandardMaterial({
                color: meshCustomHex ? effectiveColor : new THREE.Color(0xd6d3d1),
                metalness: 0.04,
                roughness: 0.85,
                side: THREE.DoubleSide,
                wireframe: isWireframe,
                emissive,
                emissiveIntensity,
                clippingPlanes: activeClips,
              });
            case 'aluminum':
              return new THREE.MeshPhysicalMaterial({
                color: meshCustomHex ? effectiveColor : new THREE.Color(0xdbe2ea),
                metalness: 0.92,
                roughness: 0.24,
                clearcoat: 0.15,
                clearcoatRoughness: 0.3,
                side: THREE.DoubleSide,
                wireframe: isWireframe,
                emissive,
                emissiveIntensity,
                clippingPlanes: activeClips,
              });
            case 'metallic':
              return new THREE.MeshPhysicalMaterial({
                color: effectiveColor,
                metalness: 0.84,
                roughness: 0.22,
                clearcoat: 0.25,
                clearcoatRoughness: 0.2,
                side: THREE.DoubleSide,
                wireframe: isWireframe,
                emissive,
                emissiveIntensity,
                clippingPlanes: activeClips,
              });
            case 'cad':
            default:
              return new THREE.MeshStandardMaterial({
                color: effectiveColor,
                metalness: 0.32,
                roughness: 0.4,
                side: THREE.DoubleSide,
                wireframe: isWireframe,
                emissive,
                emissiveIntensity,
                clippingPlanes: activeClips,
              });
          }
        };

        const oldMats = Array.isArray(child.material) ? child.material : [child.material];
        oldMats.forEach((m) => m?.dispose?.());

        const groups = child.geometry.groups;
        if (groups && groups.length > 0 && cadColors.length > 1) {
          child.material = cadColors.map((c) => makeMatForColor(c));
        } else {
          child.material = makeMatForColor(cadColors[0]);
        }
      });

      requestRender();
    };

    const rebuildGrid = () => {
      const eng = engineRef.current;
      if (!eng) return;

      while (eng.gridGroup.children.length > 0) {
        const ch = eng.gridGroup.children[0];
        eng.gridGroup.remove(ch);
        disposeObjectResources(ch);
      }

      const vpPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
      const isDark = propsRef.current.darkStudio;
      const gridSpan = eng.gridSpan;
      const maxDim = eng.maxDim;

      const gridColorMajor = isDark ? vpPalette.darkGridMajor : vpPalette.lightGridMajor;
      const gridColorMinor = isDark ? vpPalette.darkGridMinor : vpPalette.lightGridMinor;
      const grid = new THREE.GridHelper(gridSpan, 20, gridColorMajor, gridColorMinor);
      grid.position.y = -0.02;
      eng.gridGroup.add(grid);

      const axes = new THREE.AxesHelper(maxDim * 0.35);
      axes.position.set(-gridSpan * 0.45, 0.01, -gridSpan * 0.45);
      eng.gridGroup.add(axes);

      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(gridSpan, gridSpan),
        new THREE.ShadowMaterial({ opacity: isDark ? 0.24 : 0.12 }),
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = -0.03;
      shadowPlane.receiveShadow = true;
      eng.gridGroup.add(shadowPlane);

      eng.gridGroup.visible = propsRef.current.showGrid;
    };

    engineRef.current = {
      scene,
      camera,
      renderer,
      controls,
      isSoftwareGl,
      keyLight,
      fillLight,
      rimLight,
      gridGroup,
      gridSpan: 200,
      maxDim: 100,
      modelHolder,
      hoverHolder,
      pendingHolder,
      measureHolder,
      sectionPlaneHelper: null,
      clippingPlane,
      modelDiag: 100,
      modelCenter: new THREE.Vector3(),
      modelBounds: new THREE.Box3(),
      camTargetGoal: null,
      camPosGoal: null,
      explodeCurrent: 0,
      explodeGoal: 0,
      pendingFeature: null,
      lastHoverSnap: null,
      requestRender,
      fitBox,
      applyMaterials,
      rebuildGrid,
      updateProjectedLabels,
    };

    const onControlChange = () => requestRender();
    const onControlStart = () => {
      if (engineRef.current) {
        engineRef.current.camPosGoal = null;
        engineRef.current.camTargetGoal = null;
      }
    };
    controls.addEventListener('change', onControlChange);
    controls.addEventListener('start', onControlStart);

    // Raycasting helpers for hover snap & click picking
    let downX = 0;
    let downY = 0;
    let lastHoverTs = 0;
    const raycaster = new THREE.Raycaster();

    const getValidHit = (ev: PointerEvent): THREE.Intersection | null => {
      const eng = engineRef.current;
      if (!eng) return null;

      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_mouse, camera);

      const pickables: THREE.Mesh[] = [];
      eng.modelHolder.traverse((c) => {
        if (c instanceof THREE.Mesh && c.visible) pickables.push(c);
      });
      if (pickables.length === 0) return null;

      const hits = raycaster.intersectObjects(pickables, false);
      const activeAxis = propsRef.current.sectionAxis;
      return (
        hits.find((h) => {
          if (activeAxis === 'none') return true;
          return eng.clippingPlane.distanceToPoint(h.point) >= -0.01;
        }) ?? null
      );
    };

    const clearHover = () => {
      const eng = engineRef.current;
      if (!eng) return;
      if (eng.hoverHolder.children.length > 0) {
        while (eng.hoverHolder.children.length > 0) {
          const ch = eng.hoverHolder.children[0];
          eng.hoverHolder.remove(ch);
          disposeObjectResources(ch);
        }
        eng.requestRender();
      }
      if (eng.lastHoverSnap !== null) {
        eng.lastHoverSnap = null;
        propsRef.current.onHoverSnapChange(null);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (propsRef.current.tool !== 'measure') {
        clearHover();
        return;
      }
      // Don't raycast while actively orbiting with button pressed
      if (ev.buttons !== 0) return;

      const now = performance.now();
      if (now - lastHoverTs < 32) return;
      lastHoverTs = now;

      const hit = getValidHit(ev);
      const snap = hit ? resolveSnapAtHit(hit, camera, propsRef.current.snapMode) : null;

      while (eng.hoverHolder.children.length > 0) {
        const ch = eng.hoverHolder.children[0];
        eng.hoverHolder.remove(ch);
        disposeObjectResources(ch);
      }

      if (snap) {
        const vpPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
        const overlayColor = eng.pendingFeature ? vpPalette.measureB : vpPalette.measureA;
        const overlay = buildFeatureOverlayGroup(snap, overlayColor, eng.modelDiag, true);
        eng.hoverHolder.add(overlay);
      }

      eng.lastHoverSnap = snap;
      propsRef.current.onHoverSnapChange(snap);
      eng.requestRender();
    };

    const onPointerLeave = () => {
      clearHover();
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const dx = ev.clientX - downX;
      const dy = ev.clientY - downY;
      if (dx * dx + dy * dy > 25) return;

      const eng = engineRef.current;
      if (!eng) return;

      const validHit = getValidHit(ev);

      if (propsRef.current.tool === 'measure') {
        if (!validHit) return;
        const snap = resolveSnapAtHit(validHit, camera, propsRef.current.snapMode);
        if (!snap) return;

        if (!eng.pendingFeature) {
          eng.pendingFeature = snap;
          while (eng.pendingHolder.children.length > 0) {
            const ch = eng.pendingHolder.children[0];
            eng.pendingHolder.remove(ch);
            disposeObjectResources(ch);
          }
          const vpPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
          eng.pendingHolder.add(
            buildFeatureOverlayGroup(snap, vpPalette.measureA, eng.modelDiag, false),
          );
          propsRef.current.onPendingFeatureChange(snap);
          eng.requestRender();
        } else {
          const featA = eng.pendingFeature;
          const featB = snap;
          eng.pendingFeature = null;
          while (eng.pendingHolder.children.length > 0) {
            const ch = eng.pendingHolder.children[0];
            eng.pendingHolder.remove(ch);
            disposeObjectResources(ch);
          }
          propsRef.current.onPendingFeatureChange(null);
          const measurement = computeCadMeasurement(featA, featB);
          propsRef.current.onAddMeasurement(measurement);
        }
        return;
      }

      if (validHit) {
        propsRef.current.onSelectMesh(validHit.object.uuid);
      } else {
        propsRef.current.onSelectMesh(null);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      envTex.dispose();
      disposeObjectResources(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  // Swap loaded CAD model cleanly
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    while (eng.modelHolder.children.length > 0) {
      const child = eng.modelHolder.children[0];
      eng.modelHolder.remove(child);
      disposeObjectResources(child);
    }
    while (eng.gridGroup.children.length > 0) {
      const child = eng.gridGroup.children[0];
      eng.gridGroup.remove(child);
      disposeObjectResources(child);
    }
    while (eng.hoverHolder.children.length > 0) {
      const ch = eng.hoverHolder.children[0];
      eng.hoverHolder.remove(ch);
      disposeObjectResources(ch);
    }
    while (eng.pendingHolder.children.length > 0) {
      const ch = eng.pendingHolder.children[0];
      eng.pendingHolder.remove(ch);
      disposeObjectResources(ch);
    }

    eng.explodeCurrent = 0;
    eng.explodeGoal = 0;
    eng.pendingFeature = null;
    eng.lastHoverSnap = null;
    propsRef.current.onPendingFeatureChange(null);
    propsRef.current.onHoverSnapChange(null);

    if (!modelGroup) {
      eng.requestRender();
      return;
    }

    const meshes: THREE.Mesh[] = [];
    let totalTris = 0;
    modelGroup.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        meshes.push(c);
        const geom = c.geometry;
        totalTris += geom.index
          ? Math.floor(geom.index.count / 3)
          : Math.floor((geom.attributes.position?.count ?? 0) / 3);
      }
    });

    const allowEdges = meshes.length <= 600 && totalTris <= 1_200_000;
    const allowMeshShadows = meshes.length <= 500 && totalTris <= 1_000_000;
    const vpPalette = CAD_THEMES[propsRef.current.themePalette].viewport;
    for (const mesh of meshes) {
      if (!allowMeshShadows) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
      if (!allowEdges) continue;
      const vertCount = mesh.geometry.attributes.position?.count ?? 0;
      if (vertCount > 0 && vertCount < 150000) {
        const edgesGeom = new THREE.EdgesGeometry(mesh.geometry, 28);
        const edgesMat = new THREE.LineBasicMaterial({
          color: propsRef.current.darkStudio ? vpPalette.darkEdge : vpPalette.lightEdge,
          transparent: true,
          opacity: 0.48,
        });
        const edgeLines = new THREE.LineSegments(edgesGeom, edgesMat);
        edgeLines.userData.isCadEdge = true;
        edgeLines.visible = propsRef.current.showEdges;
        edgeLines.raycast = () => {};
        mesh.add(edgeLines);
      }
    }

    eng.modelHolder.add(modelGroup);

    _box.setFromObject(modelGroup);
    _box.getSize(_size);
    _box.getCenter(_center);

    const maxDim = Math.max(_size.x, _size.y, _size.z, 1);
    const diag = Math.max(_size.length(), 1);
    eng.modelDiag = diag;
    eng.modelCenter.copy(_center);
    eng.modelBounds.copy(_box);

    const d = maxDim * 1.1;
    eng.keyLight.position.set(_center.x + d * 1.4, _center.y + d * 2.1, _center.z + d * 1.4);
    eng.keyLight.target.position.copy(_center);
    eng.keyLight.shadow.camera.left = -d;
    eng.keyLight.shadow.camera.right = d;
    eng.keyLight.shadow.camera.top = d;
    eng.keyLight.shadow.camera.bottom = -d;
    eng.keyLight.shadow.camera.near = d * 0.1;
    eng.keyLight.shadow.camera.far = d * 7;
    eng.keyLight.shadow.camera.updateProjectionMatrix();

    eng.rimLight.position.set(_center.x - d * 1.5, _center.y + d * 0.9, _center.z - d * 1.5);

    const gridSpan = Math.pow(10, Math.ceil(Math.log10(maxDim * 2.2)));
    eng.gridSpan = gridSpan;
    eng.maxDim = maxDim;
    eng.rebuildGrid();

    eng.scene.fog = new THREE.FogExp2(
      propsRef.current.darkStudio ? vpPalette.darkBg : vpPalette.lightBg,
      0.08 / Math.max(gridSpan, 10),
    );

    eng.applyMaterials();
    eng.fitBox(_box, 'iso', true);
  }, [modelGroup]);

  // Clear hover highlight if leaving measure mode
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (tool !== 'measure') {
      while (eng.hoverHolder.children.length > 0) {
        const ch = eng.hoverHolder.children[0];
        eng.hoverHolder.remove(ch);
        disposeObjectResources(ch);
      }
      eng.lastHoverSnap = null;
      propsRef.current.onHoverSnapChange(null);
      eng.requestRender();
    }
  }, [tool]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const vpPalette = CAD_THEMES[themePalette].viewport;
    const bgHex = darkStudio ? vpPalette.darkBg : vpPalette.lightBg;
    eng.scene.background = new THREE.Color(bgHex);
    if (eng.scene.fog instanceof THREE.FogExp2) {
      eng.scene.fog.color.setHex(bgHex);
    }
    eng.modelHolder.traverse((c) => {
      if (c instanceof THREE.LineSegments && c.userData.isCadEdge) {
        const mat = c.material as THREE.LineBasicMaterial;
        mat.color.setHex(darkStudio ? vpPalette.darkEdge : vpPalette.lightEdge);
      }
    });
    eng.rebuildGrid();
    eng.applyMaterials();
    eng.requestRender();
  }, [darkStudio, themePalette]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.gridGroup.visible = showGrid;
    eng.requestRender();
  }, [showGrid]);

  useEffect(() => {
    engineRef.current?.applyMaterials();
  }, [
    materialStyle,
    overrideColorHex,
    partColorMap,
    wireframe,
    showEdges,
    selectedMeshUuid,
    sectionAxis,
  ]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.modelHolder.traverse((child) => {
      if (child instanceof THREE.Mesh && child.uuid in visibilityMap) {
        child.visible = visibilityMap[child.uuid];
      }
    });
    eng.requestRender();
  }, [visibilityMap]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.explodeGoal = explodeAmount;
    eng.requestRender();
  }, [explodeAmount]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    if (eng.sectionPlaneHelper) {
      eng.scene.remove(eng.sectionPlaneHelper);
      disposeObjectResources(eng.sectionPlaneHelper);
      eng.sectionPlaneHelper = null;
    }

    if (sectionAxis === 'none' || eng.modelBounds.isEmpty()) {
      eng.requestRender();
      return;
    }

    const min = eng.modelBounds.min;
    const max = eng.modelBounds.max;
    const pad = Math.max(eng.modelDiag * 0.05, 0.5);

    if (sectionAxis === 'x') {
      const cutX = THREE.MathUtils.lerp(min.x - pad, max.x + pad, sectionProgress);
      eng.clippingPlane.set(new THREE.Vector3(-1, 0, 0), cutX);
    } else if (sectionAxis === 'y') {
      const cutY = THREE.MathUtils.lerp(min.y - pad, max.y + pad, sectionProgress);
      eng.clippingPlane.set(new THREE.Vector3(0, -1, 0), cutY);
    } else {
      const cutZ = THREE.MathUtils.lerp(min.z - pad, max.z + pad, sectionProgress);
      eng.clippingPlane.set(new THREE.Vector3(0, 0, -1), cutZ);
    }

    const span = Math.max(eng.modelDiag * 0.85, 10);
    const vpPalette = CAD_THEMES[themePalette].viewport;
    const planeGeom = new THREE.EdgesGeometry(new THREE.PlaneGeometry(span, span));
    const planeFrame = new THREE.LineSegments(
      planeGeom,
      new THREE.LineBasicMaterial({
        color: vpPalette.sectionFrameHex,
        transparent: true,
        opacity: 0.75,
      }),
    );

    const center = eng.modelCenter;
    if (sectionAxis === 'x') {
      planeFrame.rotation.y = Math.PI / 2;
      planeFrame.position.set(eng.clippingPlane.constant, center.y, center.z);
    } else if (sectionAxis === 'y') {
      planeFrame.rotation.x = Math.PI / 2;
      planeFrame.position.set(center.x, eng.clippingPlane.constant, center.z);
    } else {
      planeFrame.position.set(center.x, center.y, eng.clippingPlane.constant);
    }

    eng.sectionPlaneHelper = planeFrame;
    eng.scene.add(planeFrame);
    eng.requestRender();
  }, [sectionAxis, sectionProgress, modelGroup, themePalette]);

  // Render committed measurements & active feature pair highlights in 3D
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    while (eng.measureHolder.children.length > 0) {
      const ch = eng.measureHolder.children[0];
      eng.measureHolder.remove(ch);
      disposeObjectResources(ch);
    }

    const vpPalette = CAD_THEMES[themePalette].viewport;
    const pinRadius = Math.max(eng.modelDiag * 0.008, 0.2);
    const highlightId =
      activeMeasurementId ?? (measurements.length > 0 ? measurements[measurements.length - 1].id : null);

    for (const m of measurements) {
      const isActive = m.id === highlightId;
      _vecA.set(m.start[0], m.start[1], m.start[2]);
      _vecB.set(m.end[0], m.end[1], m.end[2]);

      const lineGeom = new THREE.BufferGeometry().setFromPoints([_vecA, _vecB]);
      const lineMat = new THREE.LineBasicMaterial({
        color: isActive ? vpPalette.measureA : vpPalette.measureInactive,
        depthTest: false,
      });
      const line = new THREE.Line(lineGeom, lineMat);
      line.renderOrder = 998;
      line.raycast = () => {};
      eng.measureHolder.add(line);

      if (isActive) {
        eng.measureHolder.add(
          buildFeatureOverlayGroup(m.featureA, vpPalette.measureA, eng.modelDiag, false),
        );
        eng.measureHolder.add(
          buildFeatureOverlayGroup(m.featureB, vpPalette.measureB, eng.modelDiag, false),
        );
      } else {
        const pinGeom = new THREE.SphereGeometry(pinRadius, 12, 12);
        const pinMat = new THREE.MeshBasicMaterial({
          color: vpPalette.measureInactive,
          depthTest: false,
        });
        const pinA = new THREE.Mesh(pinGeom, pinMat);
        pinA.position.copy(_vecA);
        pinA.renderOrder = 998;
        const pinB = new THREE.Mesh(pinGeom.clone(), pinMat.clone());
        pinB.position.copy(_vecB);
        pinB.renderOrder = 998;
        eng.measureHolder.add(pinA, pinB);
      }
    }

    eng.updateProjectedLabels();
    eng.requestRender();
  }, [measurements, activeMeasurementId, themePalette, displayUnit]);

  useImperativeHandle(ref, () => ({
    setCameraPreset(preset: CameraPreset) {
      const eng = engineRef.current;
      if (!eng || !modelGroup) return;
      _box.setFromObject(eng.modelHolder);
      eng.fitBox(_box, preset, false);
    },
    fitToView() {
      const eng = engineRef.current;
      if (!eng || !modelGroup) return;
      _box.setFromObject(eng.modelHolder);
      eng.fitBox(_box, 'iso', false);
    },
    focusMesh(uuid: string) {
      const eng = engineRef.current;
      if (!eng) return;
      const target = eng.modelHolder.getObjectByProperty('uuid', uuid);
      if (!target) return;
      _box.setFromObject(target);
      eng.fitBox(_box, 'iso', false);
    },
    captureScreenshot() {
      const eng = engineRef.current;
      if (!eng) return;
      eng.renderer.render(eng.scene, eng.camera);
      const url = eng.renderer.domElement.toDataURL('image/png');
      const link = document.createElement('a');
      const base = propsRef.current.modelFileName.replace(/\.[^.]+$/, '') || 'cad-render';
      link.href = url;
      link.download = `${base}.png`;
      link.click();
    },
    clearPendingMeasurePoint() {
      const eng = engineRef.current;
      if (!eng) return;
      eng.pendingFeature = null;
      while (eng.pendingHolder.children.length > 0) {
        const ch = eng.pendingHolder.children[0];
        eng.pendingHolder.remove(ch);
        disposeObjectResources(ch);
      }
      propsRef.current.onPendingFeatureChange(null);
      eng.requestRender();
    },
  }));

  if (contextLost) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--cad-canvas)] text-[var(--cad-text-body)] p-8 text-center">
        <p className="text-base font-semibold text-[var(--cad-text-primary)]">
          WebGL rendering context interrupted
        </p>
        <p className="text-sm text-[var(--cad-text-muted)] mt-1">
          Hardware graphics resources were reset by your browser. Reload or switch models to restore the viewport.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      <div
        ref={mountRef}
        className={`w-full h-full outline-none ${
          tool === 'measure' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />
      {/* Projected 3D CAD Dimension Labels (opaque themed surface, zero backdrop-blur) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
        {projectedLabels.map((lbl) =>
          lbl.visible ? (
            <div
              key={lbl.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shadow-md ${
                lbl.id === (activeMeasurementId ?? measurements[measurements.length - 1]?.id)
                  ? 'border-[var(--cad-measure-a)] bg-[var(--cad-panel-95)] text-[var(--cad-measure-a)]'
                  : 'border-[var(--cad-border-soft)] bg-[var(--cad-panel-95)] text-[var(--cad-text-body)]'
              }`}
              style={{ transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -50%)` }}
            >
              {lbl.text}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
});
