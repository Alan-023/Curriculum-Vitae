import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Float, MeshTransmissionMaterial, useFBO, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { motionState } from '../../store/motionState';
import { createObsidianOrbMaterial } from '../../lib/createObsidianOrbMaterial';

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
}

interface RefractiveSatelliteOrbsProps {
  satGeo: THREE.BufferGeometry;
  highQuality: boolean;
  satelliteSpreadRef: React.MutableRefObject<number>;
}

/**
 * 5 Dark-Field Obsidian Refractive Crystal Satellites sharing:
 *  - 1 GPU BufferGeometry (micro-beveled Blender geodesic crystal, 1,040 tris)
 *  - 1 compiled GLSL program (`obsidian-orb-v1-darkfield`)
 *  - 1 lightweight shared HalfFloat refraction FBO (256x256, 0 passes when hidden on Hero)
 *
 * Mounted AFTER TorusKnotCore so its useFrame runs strictly after TorusKnotCore's
 * transmission pass, capturing the exact current frame with zero WebGL feedback hazards.
 */
const RefractiveSatelliteOrbs: React.FC<RefractiveSatelliteOrbsProps> = ({
  satGeo,
  highQuality,
  satelliteSpreadRef,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const pulseRef = useRef<number[]>([0, 0, 0, 0, 0]);
  const viewProjRef = useRef(new THREE.Matrix4());

  const fboSize = highQuality ? 256 : 160;
  const satFbo = useFBO(fboSize, fboSize, {
    samples: 0,
    type: THREE.HalfFloatType,
  });

  const satelliteAngles = useMemo(
    () => Array.from({ length: 5 }, (_, i) => (i / 5) * Math.PI * 2),
    []
  );

  const orbMaterials = useMemo(
    () =>
      NODE_COLORS.map((hex) =>
        createObsidianOrbMaterial({
          accentColor: hex,
          accentStrength: 0.18,
          ior: 1.54,
          roughness: 0.02,
          chromaticAberration: 0.3,
          envMapIntensity: 1.15,
        })
      ),
    []
  );

  useEffect(() => {
    return () => {
      orbMaterials.forEach((mat) => mat.dispose());
    };
  }, [orbMaterials]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const py = motionState.pointerY;
    const satelliteSpread = satelliteSpreadRef.current;

    const orbitSpeed = motionState.aumovioPulseActive ? 2.6 : 0.48;
    group.rotation.z = t * orbitSpeed;
    group.rotation.x = 0.45 + py * 0.2;

    const children = group.children;
    let anyVisible = false;
    const baseAberration = 0.28 + motionState.pointerSpeed * 0.35;

    for (let idx = 0; idx < children.length; idx++) {
      const child = children[idx];
      const isHovered = motionState.aumovioHoveredNode === idx || motionState.aumovioPulseActive;
      const targetNodeScale = satelliteSpread * (isHovered ? 1.55 : 0.98);
      const nextScale = THREE.MathUtils.lerp(
        child.scale.x,
        Math.max(0.001, targetNodeScale),
        dt * 7
      );
      child.scale.setScalar(nextScale);
      const visible = nextScale > 0.015;
      child.visible = visible;

      if (visible) {
        anyVisible = true;
        const angle = satelliteAngles[idx];
        const radius = THREE.MathUtils.lerp(0.45, 1.72, satelliteSpread);
        child.position.set(
          Math.cos(angle) * radius,
          Math.sin(angle) * radius,
          Math.sin(t * 1.6 + idx) * 0.22 * satelliteSpread
        );
        child.rotation.y = t * 0.9 + idx;
        child.rotation.x = t * 0.55;

        const nextPulse = THREE.MathUtils.lerp(
          pulseRef.current[idx],
          isHovered ? 1.0 : 0.0,
          dt * 7
        );
        pulseRef.current[idx] = nextPulse;

        const mat = orbMaterials[idx];
        mat.orbUniforms.uTime.value = t;
        mat.orbUniforms.uPulse.value = nextPulse;
        mat.orbUniforms.uChromaticAberration.value = THREE.MathUtils.lerp(
          mat.orbUniforms.uChromaticAberration.value,
          baseAberration,
          dt * 6
        );
      }
    }

    // Zero-cost Hero bypass: skip offscreen refraction capture whenever orbs are tucked away
    if (!anyVisible) return;

    // Single lightweight 256x256 capture of backdrop, rings & TorusKnot for all 5 orbs combined
    viewProjRef.current.multiplyMatrices(
      state.camera.projectionMatrix,
      state.camera.matrixWorldInverse
    );
    const oldTone = state.gl.toneMapping;
    const oldTarget = state.gl.getRenderTarget();

    group.visible = false;
    state.gl.toneMapping = THREE.NoToneMapping;
    state.gl.setRenderTarget(satFbo);
    state.gl.render(state.scene, state.camera);
    state.gl.setRenderTarget(oldTarget);
    state.gl.toneMapping = oldTone;
    group.visible = true;

    for (let idx = 0; idx < orbMaterials.length; idx++) {
      const uniforms = orbMaterials[idx].orbUniforms;
      uniforms.uSceneBuffer.value = satFbo.texture;
      uniforms.uHasSceneBuffer.value = 1;
      uniforms.uViewProjMatrix.value.copy(viewProjRef.current);
    }
  });

  return (
    <group ref={groupRef}>
      {NODE_COLORS.map((hex, idx) => (
        <mesh
          key={hex}
          geometry={satGeo}
          material={orbMaterials[idx]}
          scale={0.001}
          visible={false}
        />
      ))}
    </group>
  );
};

/**
 * Chained 3D Refractive Artifact modeled in Blender:
 *  - Lightweight Blender Low-Poly TorusKnotCore (4,576 tris vs 10,240 procedural) paired with
 *    tuned real MeshTransmissionMaterial (backsideResolution 256, resolution 512, samples 6)
 *    -> 100% genuine obsidian crystal glass matching Vercel 5220408 at a fraction of the GPU cost.
 *  - Precision 32-facet beveled Quantum Atom, 128-segment diamond-bezel Gyroscopic Rings,
 *    and 5 Dark-Field Obsidian Refractive Crystal Satellite Orbs sharing 1 GPU BufferGeometry
 *    and 1 lightweight shared FBO (0 passes on Hero).
 */
export const MorphingLiquidCore: React.FC<MorphingLiquidCoreProps> = ({ highQuality }) => {
  const { scene } = useGLTF(LIQUID_CORE_GLB_PATH);

  const rootRef = useRef<THREE.Group>(null);
  const knotRef = useRef<THREE.Mesh>(null);
  const innerGemRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);
  const transmissionRef = useRef<any>(null);
  const satelliteSpreadRef = useRef(0);

  const { viewport } = useThree();
  const isMobile = viewport.width < 4.5;

  const assets = useMemo<ExtractedCoreAssets>(() => {
    const out: ExtractedCoreAssets = {
      knotGeo: null,
      atomGeo: null,
      ringAGeo: null,
      ringBGeo: null,
      satGeo: null,
    };

    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const name = mesh.name;

      if (name === 'TorusKnotCore') {
        out.knotGeo = mesh.geometry;
      } else if (name === 'FacetedInnerSeed') {
        out.atomGeo = mesh.geometry;
      } else if (name === 'GyroRingAlpha') {
        out.ringAGeo = mesh.geometry;
      } else if (name === 'GyroRingBeta') {
        out.ringBGeo = mesh.geometry;
      } else if (name === 'SatelliteOrb' || name === 'SatellitePrism') {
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

    // Sync orbital spread to RefractiveSatelliteOrbs child (runs strictly after TorusKnot transmission)
    satelliteSpreadRef.current = satelliteSpread;

    // Dynamic rainbow chromatic aberration boost on cursor movement / simulation pulse
    if (transmissionRef.current) {
      const targetAberration =
        0.24 +
        motionState.pointerSpeed * 0.38 +
        (motionState.aumovioPulseActive ? 0.28 : 0);
      transmissionRef.current.chromaticAberration = THREE.MathUtils.lerp(
        transmissionRef.current.chromaticAberration,
        targetAberration,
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
        {/* Precision 32-Facet Beveled Inner Quantum Atom Seed (refracted through outer Liquid Glass) */}
        <mesh ref={innerGemRef} geometry={assets.atomGeo}>
          <meshStandardMaterial
            color="#e0f2fe"
            emissive="#38bdf8"
            emissiveIntensity={1.45}
            roughness={0.14}
            metalness={0.82}
          />
        </mesh>

        {/* Primary Sculptural Liquid Glass Torus-Knot (Blender Low-Poly + Tuned Real Transmission) */}
        <mesh ref={knotRef} geometry={assets.knotGeo}>
          <MeshTransmissionMaterial
            ref={transmissionRef}
            backside
            backsideThickness={0.38}
            backsideResolution={highQuality ? 256 : 128}
            samples={highQuality ? 6 : 4}
            resolution={highQuality ? 512 : 256}
            transmission={1}
            roughness={0.025}
            thickness={0.75}
            ior={1.52}
            chromaticAberration={0.26}
            anisotropy={0.32}
            distortion={0.34}
            distortionScale={0.32}
            temporalDistortion={0.18}
            attenuationDistance={2.2}
            attenuationColor="#e0f2fe"
            color="#ffffff"
          />
        </mesh>

        {/* Precision 128-Segment Diamond-Bezel Gyroscopic Ring Alpha */}
        <mesh ref={ringARef} geometry={assets.ringAGeo}>
          <meshStandardMaterial
            color="#bae6fd"
            emissive="#38bdf8"
            emissiveIntensity={0.74}
            metalness={0.92}
            roughness={0.09}
          />
        </mesh>

        {/* Precision 128-Segment Diamond-Bezel Gyroscopic Ring Beta */}
        <mesh ref={ringBRef} geometry={assets.ringBGeo}>
          <meshStandardMaterial
            color="#ddd6fe"
            emissive="#818cf8"
            emissiveIntensity={0.64}
            metalness={0.92}
            roughness={0.12}
          />
        </mesh>

        {/* 5 Dark-Field Obsidian Refractive Crystal Satellite Orbs sharing 1 Blender BufferGeometry & 1 FBO */}
        <RefractiveSatelliteOrbs
          satGeo={assets.satGeo}
          highQuality={highQuality}
          satelliteSpreadRef={satelliteSpreadRef}
        />
      </Float>
    </group>
  );
};

useGLTF.preload(LIQUID_CORE_GLB_PATH);
