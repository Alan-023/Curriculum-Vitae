import React, { useRef, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Float, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { motionState } from '../../store/motionState';

export const LIQUID_CORE_GLB_PATH = '/models/aumovio-prism.glb';

interface MorphingLiquidCoreProps {
  highQuality: boolean;
}

const NODE_COLORS = ['#38bdf8', '#818cf8', '#34d399', '#f59e0b', '#f472b6'];

interface ExtractedCoreAssets {
  knotGeo: THREE.BufferGeometry | null;
  atomGeo: THREE.BufferGeometry | null;
  ringAGeo: THREE.BufferGeometry | null;
  ringBGeo: THREE.BufferGeometry | null;
  satGeo: THREE.BufferGeometry | null;
  normalMap: THREE.Texture | null;
  thicknessMap: THREE.Texture | null;
}

/**
 * Chained 3D Refractive Artifact modeled & baked in Blender Cycles:
 *  - Precision Low-Poly Torus-Knot Core with baked High-Poly Normal + Physical Thickness maps
 *    rendered via Native Three.js r174 MeshPhysicalMaterial (single-pass transmission + RGB dispersion,
 *    eliminating expensive multi-FBO backside passes).
 *  - Precision-beveled 32-facet Quantum Seed ("Atom"), machined diamond-bezel Gyroscopic Rings,
 *    and shared instanced-geometry Satellite Prisms.
 */
export const MorphingLiquidCore: React.FC<MorphingLiquidCoreProps> = ({ highQuality }) => {
  const { scene } = useGLTF(LIQUID_CORE_GLB_PATH);

  const rootRef = useRef<THREE.Group>(null);
  const knotRef = useRef<THREE.Mesh>(null);
  const innerGemRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);
  const satellitesRef = useRef<THREE.Group>(null);
  const transmissionRef = useRef<THREE.MeshPhysicalMaterial>(null);

  const { viewport } = useThree();
  const isMobile = viewport.width < 4.5;

  const satelliteAngles = useMemo(
    () => Array.from({ length: 5 }, (_, i) => (i / 5) * Math.PI * 2),
    []
  );

  const normalScaleVec = useMemo(
    () => new THREE.Vector2(highQuality ? 0.65 : 0.45, highQuality ? 0.65 : 0.45),
    [highQuality]
  );

  const assets = useMemo<ExtractedCoreAssets>(() => {
    const out: ExtractedCoreAssets = {
      knotGeo: null,
      atomGeo: null,
      ringAGeo: null,
      ringBGeo: null,
      satGeo: null,
      normalMap: null,
      thicknessMap: null,
    };

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const name = mesh.name;

      if (name === 'TorusKnotCore') {
        out.knotGeo = mesh.geometry;
        const mat = mesh.material as THREE.MeshPhysicalMaterial | undefined;
        if (mat) {
          out.normalMap = mat.normalMap ?? null;
          out.thicknessMap = mat.thicknessMap ?? null;
        }
      } else if (name === 'FacetedInnerSeed') {
        out.atomGeo = mesh.geometry;
      } else if (name === 'GyroRingAlpha') {
        out.ringAGeo = mesh.geometry;
      } else if (name === 'GyroRingBeta') {
        out.ringBGeo = mesh.geometry;
      } else if (name === 'SatellitePrism') {
        out.satGeo = mesh.geometry;
      }
    });

    return out;
  }, [scene]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const p = motionState.scrollProgress;
    const px = motionState.pointerX;
    const py = motionState.pointerY;

    const root = rootRef.current;
    if (!root) return;

    // Piecewise smooth choreography across chapters (calibrated to frame negative space cleanly)
    let targetX = isMobile ? 0 : 1.78;
    let targetY = isMobile ? 0.85 : 0.14;
    let targetZ = 0;
    let targetScale = isMobile ? 0.68 : 0.96;
    let ringExpansion = 1.0;
    let satelliteSpread = 0.0;

    if (p < 0.22) {
      const k = THREE.MathUtils.smoothstep(p, 0.04, 0.22);
      targetX = THREE.MathUtils.lerp(isMobile ? 0 : 1.78, isMobile ? 0 : 1.65, k);
      targetY = THREE.MathUtils.lerp(isMobile ? 0.85 : 0.16, isMobile ? 0.5 : 0.42, k);
      targetZ = THREE.MathUtils.lerp(0, -0.45, k);
      targetScale = THREE.MathUtils.lerp(isMobile ? 0.68 : 0.96, isMobile ? 0.62 : 0.88, k);
      ringExpansion = THREE.MathUtils.lerp(1.0, 1.36, k);
      satelliteSpread = k;
    } else if (p < 0.52) {
      const k = THREE.MathUtils.smoothstep(p, 0.34, 0.52);
      targetX = THREE.MathUtils.lerp(isMobile ? 0 : 2.05, 0.0, k);
      targetY = THREE.MathUtils.lerp(isMobile ? 0.5 : 0.42, 0.68, k);
      targetZ = THREE.MathUtils.lerp(-0.45, -1.2, k);
      targetScale = THREE.MathUtils.lerp(isMobile ? 0.62 : 0.88, isMobile ? 0.65 : 1.04, k);
      ringExpansion = THREE.MathUtils.lerp(1.36, 1.58, k);
      satelliteSpread = 1.0 - k * 0.65;
    } else if (p < 0.82) {
      const k = THREE.MathUtils.smoothstep(p, 0.56, 0.82);
      targetX = THREE.MathUtils.lerp(0.0, isMobile ? 0 : 1.65, k);
      targetY = THREE.MathUtils.lerp(0.65, -0.15, k);
      targetZ = THREE.MathUtils.lerp(-1.15, -0.95, k);
      targetScale = THREE.MathUtils.lerp(isMobile ? 0.65 : 1.08, isMobile ? 0.58 : 0.86, k);
      ringExpansion = THREE.MathUtils.lerp(1.62, 1.18, k);
      satelliteSpread = 0.35;
    } else {
      const k = THREE.MathUtils.smoothstep(p, 0.82, 0.96);
      targetX = THREE.MathUtils.lerp(isMobile ? 0 : 1.65, 0.0, k);
      targetY = THREE.MathUtils.lerp(-0.15, 0.05, k);
      targetZ = THREE.MathUtils.lerp(-0.95, -0.45, k);
      targetScale = THREE.MathUtils.lerp(isMobile ? 0.58 : 0.86, isMobile ? 0.72 : 1.05, k);
      ringExpansion = THREE.MathUtils.lerp(1.18, 1.45, k);
      satelliteSpread = k * 0.75;
    }

    // Smooth pointer parallax coupled to position & tilt
    root.position.x = THREE.MathUtils.lerp(root.position.x, targetX + px * 0.28, dt * 4.2);
    root.position.y = THREE.MathUtils.lerp(root.position.y, targetY + py * 0.22, dt * 4.2);
    root.position.z = THREE.MathUtils.lerp(root.position.z, targetZ, dt * 4.2);

    const s = THREE.MathUtils.lerp(root.scale.x, targetScale, dt * 4.5);
    root.scale.setScalar(s);

    // Chained rotation driven by time + scroll progress + pointer
    if (knotRef.current) {
      knotRef.current.rotation.x = t * 0.24 + p * Math.PI * 2.2 - py * 0.35;
      knotRef.current.rotation.y = t * 0.32 + p * Math.PI * 3.0 + px * 0.45;
    }

    if (innerGemRef.current) {
      const pulseBoost = motionState.aumovioPulseActive ? 1.32 + Math.sin(t * 14) * 0.12 : 1.0;
      innerGemRef.current.rotation.y = -t * 0.65;
      innerGemRef.current.rotation.z = t * 0.42;
      innerGemRef.current.scale.setScalar(
        THREE.MathUtils.lerp(innerGemRef.current.scale.x, pulseBoost, dt * 8)
      );
    }

    if (ringARef.current && ringBRef.current) {
      ringARef.current.rotation.x = 0.85 + Math.sin(t * 0.4) * 0.25 + p * 2.4;
      ringARef.current.rotation.y = t * 0.35 + px * 0.3;
      ringARef.current.scale.setScalar(
        THREE.MathUtils.lerp(ringARef.current.scale.x, ringExpansion, dt * 4)
      );

      ringBRef.current.rotation.x = -0.75 + Math.cos(t * 0.35) * 0.25 - p * 2.1;
      ringBRef.current.rotation.z = t * 0.28 + py * 0.3;
      ringBRef.current.scale.setScalar(
        THREE.MathUtils.lerp(ringBRef.current.scale.x, ringExpansion * 1.12, dt * 4)
      );
    }

    // Distributed Orchestrator Satellite Nodes (skip GPU submission when tucked away!)
    if (satellitesRef.current) {
      const orbitSpeed = motionState.aumovioPulseActive ? 2.6 : 0.48;
      satellitesRef.current.rotation.z = t * orbitSpeed;
      satellitesRef.current.rotation.x = 0.45 + py * 0.2;

      const children = satellitesRef.current.children;
      for (let idx = 0; idx < children.length; idx++) {
        const child = children[idx];
        const isHovered = motionState.aumovioHoveredNode === idx || motionState.aumovioPulseActive;
        const targetNodeScale = satelliteSpread * (isHovered ? 1.55 : 0.95);
        const nextScale = THREE.MathUtils.lerp(child.scale.x, Math.max(0.001, targetNodeScale), dt * 7);
        child.scale.setScalar(nextScale);
        const visible = nextScale > 0.015;
        child.visible = visible;

        if (visible) {
          const angle = satelliteAngles[idx];
          const radius = THREE.MathUtils.lerp(0.45, 1.72, satelliteSpread);
          child.position.set(
            Math.cos(angle) * radius,
            Math.sin(angle) * radius,
            Math.sin(t * 1.6 + idx) * 0.22 * satelliteSpread
          );
          child.rotation.y = t * 1.1 + idx;
          child.rotation.x = t * 0.7;
        }
      }
    }

    // Dynamic physical RGB chromatic dispersion boost on cursor movement / simulation pulse
    if (transmissionRef.current) {
      const targetDispersion =
        0.82 +
        motionState.pointerSpeed * 0.9 +
        (motionState.aumovioPulseActive ? 0.65 : 0);
      transmissionRef.current.dispersion = THREE.MathUtils.lerp(
        transmissionRef.current.dispersion,
        targetDispersion,
        dt * 6
      );
    }
  });

  if (!assets.knotGeo || !assets.atomGeo || !assets.ringAGeo || !assets.ringBGeo || !assets.satGeo) {
    return null;
  }

  return (
    <group ref={rootRef} position={[1.78, 0.14, 0]}>
      <Float speed={1.8} rotationIntensity={0.22} floatIntensity={0.35}>
        {/* Precision-Beveled Inner Quantum Atom Seed (refracted through outer Liquid Glass) */}
        <mesh ref={innerGemRef} geometry={assets.atomGeo}>
          <meshPhysicalMaterial
            color="#bae6fd"
            emissive="#38bdf8"
            emissiveIntensity={0.58}
            roughness={0.07}
            metalness={0.92}
            clearcoat={1}
            clearcoatRoughness={0.03}
            envMapIntensity={2.1}
          />
        </mesh>

        {/* Sculpted Liquid Glass Torus-Knot (Blender Low-Poly + Cycles Normal & Thickness Maps) */}
        <mesh ref={knotRef} geometry={assets.knotGeo}>
          <meshPhysicalMaterial
            ref={transmissionRef}
            transmission={1}
            thickness={0.95}
            thicknessMap={assets.thicknessMap}
            normalMap={assets.normalMap}
            normalScale={normalScaleVec}
            ior={1.52}
            dispersion={0.82}
            iridescence={0.24}
            iridescenceIOR={1.55}
            iridescenceThicknessRange={[180, 480]}
            clearcoat={1}
            clearcoatRoughness={0.02}
            roughness={0.018}
            metalness={0}
            attenuationDistance={3.4}
            attenuationColor="#bae6fd"
            color="#ffffff"
            envMapIntensity={1.65}
          />
        </mesh>

        {/* Machined Diamond-Bezel Gyroscopic Ring Alpha */}
        <mesh ref={ringARef} geometry={assets.ringAGeo}>
          <meshPhysicalMaterial
            color="#e0f2fe"
            emissive="#38bdf8"
            emissiveIntensity={0.22}
            metalness={0.98}
            roughness={0.055}
            clearcoat={1}
            clearcoatRoughness={0.03}
            envMapIntensity={2.25}
          />
        </mesh>

        {/* Machined Diamond-Bezel Gyroscopic Ring Beta */}
        <mesh ref={ringBRef} geometry={assets.ringBGeo}>
          <meshPhysicalMaterial
            color="#ede9fe"
            emissive="#818cf8"
            emissiveIntensity={0.2}
            metalness={0.98}
            roughness={0.065}
            clearcoat={1}
            clearcoatRoughness={0.035}
            envMapIntensity={2.25}
          />
        </mesh>

        {/* 5 Precision-Cut Orbital Satellite Prisms sharing 1 Blender BufferGeometry */}
        <group ref={satellitesRef}>
          {NODE_COLORS.map((hex) => (
            <mesh key={hex} geometry={assets.satGeo!} scale={0.001} visible={false}>
              <meshPhysicalMaterial
                color="#ffffff"
                emissive={hex}
                emissiveIntensity={2.05}
                roughness={0.08}
                metalness={0.58}
                clearcoat={1}
                clearcoatRoughness={0.04}
              />
            </mesh>
          ))}
        </group>
      </Float>
    </group>
  );
};

useGLTF.preload(LIQUID_CORE_GLB_PATH);
