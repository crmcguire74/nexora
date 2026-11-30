import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Rotate3d } from 'lucide-react';
import {
  FloorComponentTemplate,
  FloorFurniture,
  FloorOpening,
} from '../../types/diagram';
import { LibraryItem } from '../../engine/libraries';
import {
  buildFloorAsset3D,
  buildFloorOpeningPreview3D,
  disposeObject3D,
  renderLibraryItem3DThumbnail,
} from '../../engine/floor3dAssets';

/**
 * Displays a crisp cached 3D studio thumbnail for any Floor Plan LibraryItem.
 */
export const LibraryItem3DThumb: React.FC<{
  item: LibraryItem;
  className?: string;
}> = ({ item, className = 'w-9 h-9' }) => {
  const [src, setSrc] = useState<string>('');
  const signature = useMemo(
    () =>
      item.customFloorTemplate
        ? JSON.stringify(item.customFloorTemplate)
        : item.id,
    [item]
  );

  useEffect(() => {
    let cancelled = false;
    const id = window.requestAnimationFrame(() => {
      if (cancelled) return;
      const url = renderLibraryItem3DThumbnail(item);
      if (!cancelled && url) setSrc(url);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
    };
  }, [item, signature]);

  if (!src) {
    return (
      <div
        className={`${className} rounded-md bg-slate-100 dark:bg-slate-800/70 animate-pulse`}
        aria-hidden="true"
      />
    );
  }

  return (
    <img
      src={src}
      alt={`${item.label} 3D view`}
      className={`${className} object-contain select-none pointer-events-none`}
      draggable={false}
    />
  );
};

interface InteractiveStageProps {
  darkMode: boolean;
  height?: number;
  buildModel: () => THREE.Group;
  modelSignature: string;
  initialYaw?: number;
  initialPitch?: number;
}

/**
 * Shared rotatable 3D turntable stage used in both the Properties Inspector
 * and the Custom Floor Plan Component Studio modal.
 */
const InteractiveTurntable3DStage: React.FC<InteractiveStageProps> = ({
  darkMode,
  height = 148,
  buildModel,
  modelSignature,
  initialYaw = 0.72,
  initialPitch = 0.44,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const angleRef = useRef({ yaw: initialYaw, pitch: initialPitch });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    holder: THREE.Group;
    dist: number;
    centerY: number;
    renderNow: () => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 260;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'default',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#94A3B8', 1.35);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#FFF7ED', 1.65);
    key.position.set(4, 7, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight('#CBD5E1', 0.65);
    fill.position.set(-4, 3, -4);
    scene.add(fill);

    const discGeo = new THREE.CylinderGeometry(1.35, 1.4, 0.03, 36);
    const discMat = new THREE.MeshStandardMaterial({
      color: darkMode ? '#1E293B' : '#E2E8F0',
      roughness: 0.7,
      metalness: 0.05,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.02;
    scene.add(disc);

    const holder = new THREE.Group();
    scene.add(holder);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 80);

    const ctxObj = {
      renderer,
      scene,
      camera,
      holder,
      dist: 3.2,
      centerY: 0.5,
      renderNow: () => {
        const { yaw, pitch } = angleRef.current;
        const d = ctxObj.dist;
        camera.position.set(
          Math.sin(yaw) * Math.cos(pitch) * d,
          ctxObj.centerY + Math.sin(pitch) * d,
          Math.cos(yaw) * Math.cos(pitch) * d
        );
        camera.lookAt(0, ctxObj.centerY, 0);
        renderer.render(scene, camera);
      },
    };
    sceneRef.current = ctxObj;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !sceneRef.current) return;
      const w = Math.max(120, Math.round(entry.contentRect.width));
      sceneRef.current.renderer.setSize(w, height);
      sceneRef.current.camera.aspect = w / height;
      sceneRef.current.camera.updateProjectionMatrix();
      sceneRef.current.renderNow();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      disposeObject3D(scene);
      renderer.dispose();
      sceneRef.current = null;
    };
  }, [darkMode, height]);

  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;

    while (ctx.holder.children.length > 0) {
      const ch = ctx.holder.children[0];
      ctx.holder.remove(ch);
      disposeObject3D(ch);
    }

    const model = buildModel();
    ctx.holder.add(model);

    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    model.position.set(-center.x, -box.min.y, -center.z);
    const maxDim = Math.max(size.x, size.y, size.z, 0.7);
    ctx.dist = maxDim * 2.15;
    ctx.centerY = size.y * 0.48;
    ctx.renderNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelSignature, darkMode, height]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !sceneRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    angleRef.current.yaw -= dx * 0.012;
    angleRef.current.pitch = Math.max(
      0.08,
      Math.min(1.3, angleRef.current.pitch + dy * 0.01)
    );
    sceneRef.current.renderNow();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-b from-slate-50 to-slate-100/90 dark:from-[#0B1220] dark:to-[#070B12]">
      <div
        ref={mountRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ height }}
        className="w-full cursor-grab active:cursor-grabbing select-none"
        title="Drag to rotate 3D preview"
      />
      <div className="absolute bottom-1.5 right-2 pointer-events-none flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/90 dark:bg-[#0D1422]/90 text-[10px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70">
        <Rotate3d className="w-3 h-3 text-teal-600 dark:text-teal-400" />
        <span>Drag 3D</span>
      </div>
    </div>
  );
};

/**
 * Interactive rotatable 3D asset stage inside the Right Properties Inspector.
 * Updates live as the user applies colors, textures, custom parts, or resizes dimensions.
 */
export const InteractiveAsset3DPreview: React.FC<{
  furniture: FloorFurniture;
  darkMode: boolean;
  height?: number;
}> = ({ furniture, darkMode, height = 148 }) => {
  const signature = useMemo(
    () =>
      JSON.stringify([
        furniture.type,
        furniture.width,
        furniture.depth,
        furniture.height,
        furniture.color,
        furniture.texture,
        furniture.customShape2d,
        furniture.customParts,
      ]),
    [
      furniture.type,
      furniture.width,
      furniture.depth,
      furniture.height,
      furniture.color,
      furniture.texture,
      furniture.customShape2d,
      furniture.customParts,
    ]
  );

  return (
    <InteractiveTurntable3DStage
      darkMode={darkMode}
      height={height}
      modelSignature={signature}
      buildModel={() =>
        buildFloorAsset3D(
          { ...furniture, x: 0, y: 0, rotation: 0, elevation: 0 },
          { isSoftwareGl: true }
        )
      }
    />
  );
};

/**
 * Interactive rotatable 3D wall-cutaway preview for doors and windows (both placed and templates).
 */
export const InteractiveOpening3DPreview: React.FC<{
  opening: FloorOpening | FloorComponentTemplate;
  darkMode: boolean;
  height?: number;
}> = ({ opening, darkMode, height = 148 }) => {
  const signature = useMemo(
    () =>
      JSON.stringify([
        'openingKind' in opening ? opening.openingKind : opening.kind,
        opening.width,
        opening.height,
        opening.sillHeight,
        opening.swing,
        opening.swingInward,
        opening.color,
        opening.texture,
        opening.mullionsX,
        opening.mullionsY,
      ]),
    [opening]
  );

  return (
    <InteractiveTurntable3DStage
      darkMode={darkMode}
      height={height}
      initialYaw={0.46}
      initialPitch={0.28}
      modelSignature={signature}
      buildModel={() =>
        buildFloorOpeningPreview3D(opening, { isSoftwareGl: true })
      }
    />
  );
};
