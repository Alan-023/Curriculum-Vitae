import React, { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { motionState } from '../../store/motionState';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uPointer;
  uniform float uVelocity;
  uniform float uScroll;
  uniform vec2 uResolution;
  uniform vec3 uChapterTint;
  varying vec2 vUv;

  // Smooth trigonometric fluid flow field
  float waveField(vec2 p, float t) {
    float v = sin((p.x * 2.1 + t * 0.35) + cos(p.y * 1.9 - t * 0.28));
    v += 0.55 * sin((p.y * 3.4 - t * 0.42) + sin(p.x * 2.7 + t * 0.31));
    v += 0.32 * cos((p.x - p.y) * 4.2 + t * 0.5);
    return v * 0.53475935;
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 2.0;

    vec2 mouse = uPointer * vec2(aspect, 1.0);
    vec2 diff = p - mouse;
    float distToMouse = length(diff);

    // Cursor fluid ripple displacement
    float ripple = exp(-distToMouse * 2.1) * (0.24 + uVelocity * 0.45);
    vec2 dir = diff / max(distToMouse, 0.0001);
    vec2 warped = p + dir * ripple * sin(distToMouse * 7.0 - uTime * 3.2) * 0.18;

    // Scroll shifts harmonic phase smoothly across chapters
    float phase = uScroll * 3.6;
    float f1 = waveField(warped * 1.15 + vec2(0.0, phase * 0.35), uTime);
    float f2 = waveField(warped * 1.85 - vec2(phase * 0.25, 0.0), uTime * 1.2 + 1.7);

    // Base deep obsidian space
    vec3 col = vec3(0.012, 0.016, 0.030);

    // Luminous caustic ribbons (identical spectrum, faster algebraic power curve)
    float ribbonA = smoothstep(0.18, 0.88, f1 * 0.5 + 0.5);
    float ribbonB = smoothstep(0.28, 0.92, f2 * 0.5 + 0.5);
    float cd = max(0.0, 1.0 - abs(f1 - f2) * 2.6);
    float cd2 = cd * cd;
    float causticLine = cd2 * cd2 * sqrt(cd);

    vec3 indigoDeep = vec3(0.22, 0.18, 0.62);

    col += uChapterTint * ribbonA * 0.22;
    col += indigoDeep * ribbonB * 0.24;
    col += mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.72, 0.86), uv.x) * causticLine * 0.32;

    // Cursor chromatic aura behind glass
    float cursorGlow = exp(-distToMouse * 1.85);
    col += vec3(0.16, 0.62, 0.95) * cursorGlow * (0.18 + uVelocity * 0.22);
    col += vec3(0.72, 0.34, 0.88) * exp(-length(p - mouse * 0.82) * 2.3) * 0.11;

    // Gentle vignette to keep edges ultra-clean
    float vig = 1.0 - smoothstep(0.65, 1.95, length(p * vec2(0.75, 1.0)));
    col *= (0.55 + 0.45 * vig);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const CYAN_OPTICAL = new THREE.Color(0.08, 0.52, 0.82);
const EMERALD_PULSE = new THREE.Color(0.08, 0.62, 0.48);
const WARM_PRISM = new THREE.Color(0.82, 0.42, 0.18);
const TEMP_TINT = new THREE.Color();

export const ReactiveShaderBackdrop: React.FC = () => {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const { viewport, size } = useThree();
  const smoothPointer = useRef(new THREE.Vector2(0, 0));
  const smoothScroll = useRef(0);
  const smoothVel = useRef(0);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uVelocity: { value: 0 },
      uScroll: { value: 0 },
      uResolution: { value: new THREE.Vector2(1920, 1080) },
      uChapterTint: { value: CYAN_OPTICAL.clone() },
    }),
    []
  );

  useFrame((state, delta) => {
    const mat = matRef.current;
    if (!mat) return;

    const dt = Math.min(delta, 0.05);
    mat.uniforms.uTime.value = state.clock.elapsedTime;
    mat.uniforms.uResolution.value.set(size.width, size.height);

    smoothPointer.current.x = THREE.MathUtils.lerp(
      smoothPointer.current.x,
      motionState.pointerX,
      dt * 5.5
    );
    smoothPointer.current.y = THREE.MathUtils.lerp(
      smoothPointer.current.y,
      motionState.pointerY,
      dt * 5.5
    );
    smoothScroll.current = THREE.MathUtils.lerp(
      smoothScroll.current,
      motionState.scrollProgress,
      dt * 6.0
    );
    smoothVel.current = THREE.MathUtils.lerp(
      smoothVel.current,
      motionState.pointerSpeed + Math.min(Math.abs(motionState.scrollVelocity) * 0.015, 0.6),
      dt * 7.0
    );

    const sc = smoothScroll.current;
    const t1 = THREE.MathUtils.smoothstep(sc, 0.18, 0.45);
    const t2 = THREE.MathUtils.smoothstep(sc, 0.5, 0.78) * 0.55;
    TEMP_TINT.copy(CYAN_OPTICAL).lerp(EMERALD_PULSE, t1).lerp(WARM_PRISM, t2);
    mat.uniforms.uChapterTint.value.copy(TEMP_TINT);

    mat.uniforms.uPointer.value.copy(smoothPointer.current);
    mat.uniforms.uScroll.value = sc;
    mat.uniforms.uVelocity.value = smoothVel.current;
  });

  const scaleFactor = 2.15;

  return (
    <mesh
      position={[0, 0, -4.5]}
      scale={[viewport.width * scaleFactor, viewport.height * scaleFactor, 1]}
      renderOrder={-10}
    >
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  );
};
