import React, { Suspense, useState, useMemo, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  Bounds,
  Center,
  Environment,
  OrbitControls,
  useGLTF,
} from '@react-three/drei';
import * as THREE from 'three';
import { Box, RotateCcw, Upload } from 'lucide-react';
import { LiquidGlassCard } from '../ui/LiquidGlassCard';
import { createLiquidPrismMaterial } from '../../lib/createLiquidPrismMaterial';
import type { PortfolioContent } from '../../data/portfolioData';

export const DEFAULT_GLB_PATH = '/models/aumovio-prism.glb';

const SandboxTransmissionConfig: React.FC = () => {
  const { gl } = useThree();
  useEffect(() => {
    gl.transmissionResolutionScale = 0.75;
  }, [gl]);
  return null;
};

interface RefractiveGLBModelProps {
  url: string;
  isDefaultModel: boolean;
  isInView: boolean;
  ior: number;
  dispersion: number;
  distortion: number;
}

const RefractiveGLBModel: React.FC<RefractiveGLBModelProps> = ({
  url,
  isDefaultModel,
  isInView,
  ior,
  dispersion,
  distortion,
}) => {
  const { scene } = useGLTF(url);
  const groupRef = useRef<THREE.Group>(null);
  const { invalidate } = useThree();

  // Extract meshes + any Cycles-baked optical maps from loaded .glb
  const extractedMeshes = useMemo(() => {
    const list: {
      geometry: THREE.BufferGeometry;
      position: THREE.Vector3;
      quaternion: THREE.Quaternion;
      scale: THREE.Vector3;
      name: string;
      normalMap: THREE.Texture | null;
      thicknessMap: THREE.Texture | null;
    }[] = [];

    scene.updateMatrixWorld(true);
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        // Hide SatelliteOrb template node inside default sculpture inspector
        if (isDefaultModel && (m.name === 'SatelliteOrb' || m.name === 'SatellitePrism')) return;

        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        m.matrixWorld.decompose(pos, quat, scl);

        // Give the two gyroscopic rings their iconic 3D spatial tilt inside the inspector
        if (isDefaultModel && m.name === 'GyroRingAlpha') {
          quat.setFromEuler(new THREE.Euler(0.72, 0.28, 0));
        } else if (isDefaultModel && m.name === 'GyroRingBeta') {
          quat.setFromEuler(new THREE.Euler(-0.68, 0, 0.32));
        }

        const srcMat = m.material as THREE.MeshPhysicalMaterial | undefined;
        list.push({
          geometry: m.geometry,
          position: pos,
          quaternion: quat,
          scale: scl,
          name: m.name || 'glb-part',
          normalMap: srcMat?.normalMap ?? null,
          thicknessMap: srcMat?.thicknessMap ?? null,
        });
      }
    });
    return list;
  }, [scene, isDefaultModel]);

  // Shared single-pass LiquidPrismMaterials (mutated in-place on preset changes -> 0 shader recompiles)
  const materials = useMemo(() => {
    const mappedPart = extractedMeshes.find((m) => m.normalMap || m.thicknessMap);
    const sharedGlass = createLiquidPrismMaterial({
      ior: 1.52,
      thickness: 0.78,
      roughness: 0.015,
      chromaticAberration: 0.24,
      distortion: 0.26,
      internalReflection: 0.34,
      attenuationDistance: 2.6,
      attenuationColor: '#ffffff',
      envMapIntensity: 1.05,
    });

    const mappedGlass = createLiquidPrismMaterial({
      ior: 1.52,
      thickness: 0.82,
      roughness: 0.015,
      chromaticAberration: 0.24,
      distortion: 0.26,
      internalReflection: 0.36,
      attenuationDistance: 2.6,
      attenuationColor: '#ffffff',
      envMapIntensity: 1.05,
      normalMap: mappedPart?.normalMap ?? null,
      thicknessMap: mappedPart?.thicknessMap ?? null,
      normalScale: 0.12,
    });

    return { sharedGlass, mappedGlass };
  }, [extractedMeshes]);

  useEffect(() => {
    return () => {
      materials.sharedGlass.dispose();
      materials.mappedGlass.dispose();
    };
  }, [materials]);

  // Update optical parameters smoothly in-place without recreating materials
  useEffect(() => {
    const normVal = 0.06 + distortion * 0.22;

    for (const mat of [materials.sharedGlass, materials.mappedGlass]) {
      mat.ior = ior;
      mat.thickness = 0.8 + distortion * 0.45;
      mat.prismUniforms.uChromaticAberration.value = dispersion;
      mat.prismUniforms.uDistortion.value = distortion;
      if (mat.normalMap) {
        mat.normalScale.set(normVal, normVal);
      }
    }
    invalidate();
  }, [ior, dispersion, distortion, materials, invalidate]);

  useFrame((state, delta) => {
    if (!isInView) return;
    const t = state.clock.elapsedTime;
    materials.sharedGlass.prismUniforms.uTime.value = t;
    materials.mappedGlass.prismUniforms.uTime.value = t;
    if (groupRef.current) {
      groupRef.current.rotation.y += Math.min(delta, 0.05) * 0.42;
    }
  });

  return (
    <Bounds fit clip observe margin={1.35}>
      <Center>
        <group ref={groupRef}>
          {extractedMeshes.map((item, index) => (
            <mesh
              key={`${item.name}-${index}`}
              geometry={item.geometry}
              position={item.position}
              quaternion={item.quaternion}
              scale={item.scale}
              material={
                item.normalMap || item.thicknessMap
                  ? materials.mappedGlass
                  : materials.sharedGlass
              }
            />
          ))}
        </group>
      </Center>
    </Bounds>
  );
};

useGLTF.preload(DEFAULT_GLB_PATH);

interface GLBOpticalSandboxProps {
  content: PortfolioContent['glbStage'];
}

export const GLBOpticalSandbox: React.FC<GLBOpticalSandboxProps> = ({ content }) => {
  const [modelUrl, setModelUrl] = useState<string>(DEFAULT_GLB_PATH);
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [activePresetIdx, setActivePresetIdx] = useState<number>(0);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);

  const preset = content.presets[activePresetIdx] ?? content.presets[0];

  // Pause second WebGL canvas completely when scrolled away (0% GPU/CPU usage offscreen)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry.isIntersecting);
      },
      { rootMargin: '220px 0px', threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (modelUrl.startsWith('blob:')) {
        URL.revokeObjectURL(modelUrl);
      }
    };
  }, [modelUrl]);

  const loadFile = (file: File) => {
    if (!file.name.toLowerCase().endsWith('.glb') && !file.name.toLowerCase().endsWith('.gltf')) {
      return;
    }
    const blobUrl = URL.createObjectURL(file);
    setModelUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return blobUrl;
    });
    setCustomFileName(file.name);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
  };

  const resetDefault = () => {
    setModelUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return DEFAULT_GLB_PATH;
    });
    setCustomFileName(null);
  };

  return (
    <section
      id="lab3d"
      className="relative mx-auto w-full max-w-7xl px-5 py-20 sm:px-8 lg:py-28"
    >
      <LiquidGlassCard glossiness="0.7" tiltStrength={1.2} className="p-6 sm:p-8 lg:p-10">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left Controls & Material Optics Spec */}
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-[#061826]/70 px-3 py-1 text-[10px] font-mono-tech tracking-widest text-cyan-200 uppercase">
              <Box className="h-3.5 w-3.5 text-cyan-300" />
              <span>{content.eyebrow}</span>
            </div>

            <h2 className="leading-tight tracking-tight">
              <span className="font-display text-3xl sm:text-4xl font-extrabold text-white">
                {content.title}{' '}
              </span>
              <span className="font-serif-editorial prismatic-text text-4xl sm:text-5xl italic font-normal">
                {content.titleEditorial}
              </span>
            </h2>

            <p className="text-sm leading-relaxed text-slate-200/92">
              {content.description}
            </p>

            {/* Optical IOR Presets */}
            <div className="space-y-2 pt-1">
              <p className="font-mono-tech text-[11px] text-slate-300/90 uppercase tracking-wider">
                Refraction Material Preset
              </p>
              <div className="flex flex-col gap-2">
                {content.presets.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePresetIdx(idx)}
                    className={`flex items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-xs backdrop-blur-md transition cursor-pointer ${
                      activePresetIdx === idx
                        ? 'border-cyan-300/65 bg-[#082236]/78 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.42),0_10px_24px_rgba(0,0,0,0.45)]'
                        : 'border-white/16 bg-[#060b18]/60 text-slate-200 hover:border-white/30 hover:bg-[#0a1326]/74 hover:text-white'
                    }`}
                  >
                    <span className="font-semibold">{p.label}</span>
                    <span className="font-mono-tech text-[10px] text-cyan-200">
                      CA {p.dispersion.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* File Upload / Custom GLB Loader */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <label className="liquid-glass-pill glass-gloss-60 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white transition hover:border-cyan-300/60 cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-cyan-300" />
                <span>Load Custom .GLB</span>
                <input
                  type="file"
                  accept=".glb,.gltf"
                  onChange={handleFileInput}
                  className="hidden"
                />
              </label>

              {customFileName && (
                <button
                  type="button"
                  onClick={resetDefault}
                  className="liquid-glass-pill glass-gloss-60 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs text-slate-200 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{content.resetModel}</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Interactive 3D WebGL GLB Viewport */}
          <div
            ref={viewportRef}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={handleDrop}
            className={`lg:col-span-7 relative h-[380px] sm:h-[430px] w-full overflow-hidden rounded-[20px] border transition-colors ${
              isDraggingOver
                ? 'border-cyan-300 bg-cyan-400/10'
                : 'border-white/12 bg-[#04060d]/90'
            }`}
          >
            <Canvas
              frameloop={isInView ? 'always' : 'demand'}
              dpr={[1, 1.5]}
              camera={{ position: [0, 0, 4.2], fov: 42 }}
              gl={{
                antialias: true,
                alpha: false,
                stencil: false,
                powerPreference: 'high-performance',
              }}
              className="h-full w-full cursor-grab active:cursor-grabbing"
            >
              <color attach="background" args={['#04060d']} />
              <SandboxTransmissionConfig />
              <ambientLight intensity={0.55} />
              <directionalLight position={[5, 6, 5]} intensity={1.85} />

              {/* Colorful Backlit Chromatic Backdrop so GLB Refraction Pops Vividly */}
              <mesh position={[0, 0, -2.6]}>
                <planeGeometry args={[9, 6]} />
                <meshBasicMaterial color="#0b132b" />
              </mesh>
              <mesh position={[-1.2, 0.6, -2.2]}>
                <sphereGeometry args={[0.85, 20, 16]} />
                <meshBasicMaterial color="#38bdf8" />
              </mesh>
              <mesh position={[1.25, -0.55, -2.2]}>
                <sphereGeometry args={[0.85, 20, 16]} />
                <meshBasicMaterial color="#c084fc" />
              </mesh>
              <mesh position={[0.1, -0.9, -2.3]}>
                <sphereGeometry args={[0.65, 20, 16]} />
                <meshBasicMaterial color="#fb923c" />
              </mesh>

              <Suspense fallback={null}>
                <Environment files="/env/liquid-studio.hdr" environmentIntensity={1.0} />
                <RefractiveGLBModel
                  url={modelUrl}
                  isDefaultModel={customFileName === null}
                  isInView={isInView}
                  ior={preset.ior}
                  dispersion={preset.dispersion}
                  distortion={preset.distortion}
                />
              </Suspense>

              <OrbitControls
                enablePan={false}
                enableZoom={true}
                minDistance={2.4}
                maxDistance={6.5}
                dampingFactor={0.06}
              />
            </Canvas>

            {/* Viewport HUD */}
            <div className="pointer-events-none absolute inset-x-4 bottom-3 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-tech rounded-full border border-white/15 bg-black/55 px-3 py-1 text-[10px] text-slate-200 backdrop-blur-md">
                {customFileName ? `MODEL // ${customFileName}` : 'MODEL // aumovio-prism.glb'}
              </span>
              <span className="font-mono-tech rounded-full border border-white/10 bg-black/55 px-3 py-1 text-[10px] text-cyan-200 backdrop-blur-md">
                {content.dropHint}
              </span>
            </div>
          </div>
        </div>
      </LiquidGlassCard>
    </section>
  );
};
