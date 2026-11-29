import React, { Suspense, useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Environment, PerformanceMonitor } from '@react-three/drei';
import { ReactiveShaderBackdrop } from './ReactiveShaderBackdrop';
import { MorphingLiquidCore } from './MorphingLiquidCore';

const TransmissionScaleController: React.FC<{ highQuality: boolean }> = ({ highQuality }) => {
  const { gl } = useThree();

  useEffect(() => {
    gl.transmissionResolutionScale = highQuality ? 0.55 : 0.35;
  }, [gl, highQuality]);

  return null;
};

/**
 * Persistent Full-Viewport WebGL Stage powered by Blender Cycles Crisp 4-Spectrum Studio HDRI,
 * Single-Pass LiquidPrismMaterial (wide prismatic RGB refraction + simulated double-wall reflections),
 * and Adaptive GPU Scaling.
 */
export const SceneCanvas: React.FC = () => {
  const [highQuality, setHighQuality] = useState(true);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 h-screen w-screen overflow-hidden">
      <Canvas
        dpr={highQuality ? [1, 1.5] : [1, 1]}
        camera={{ position: [0, 0, 5.2], fov: 42 }}
        gl={{
          antialias: true,
          alpha: false,
          stencil: false,
          powerPreference: 'high-performance',
        }}
      >
        <color attach="background" args={['#030407']} />

        <TransmissionScaleController highQuality={highQuality} />

        <PerformanceMonitor
          onDecline={() => setHighQuality(false)}
          onIncline={() => setHighQuality(true)}
        />

        <ambientLight intensity={0.45} />
        <directionalLight position={[6, 8, 5]} intensity={2.0} color="#f8fafc" />
        <pointLight position={[-5, -3, 3]} intensity={1.65} color="#38bdf8" />
        <pointLight position={[4, -4, 2]} intensity={1.45} color="#a855f7" />

        <Suspense fallback={null}>
          {/* Pre-Baked Blender Cycles Crisp 4-Spectrum Studio HDRI (Zero CDN Latency, Zero Runtime CubeCam) */}
          <Environment files="/env/liquid-studio.hdr" environmentIntensity={1.45} />
          <ReactiveShaderBackdrop />
          <MorphingLiquidCore highQuality={highQuality} />
        </Suspense>
      </Canvas>
    </div>
  );
};
