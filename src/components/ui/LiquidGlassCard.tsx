import React, { useRef, useEffect } from 'react';
import { cn } from '../../lib/cn';
import { registerLiquidGlassCard } from '../../lib/liquidGlassRegistry';

export type OpticalGlossiness = '0.6' | '0.7' | '0.8' | '0.9';

const GLOSSINESS_CLASS: Record<OpticalGlossiness, string> = {
  '0.6': 'glass-gloss-60',
  '0.7': 'glass-gloss-70',
  '0.8': 'glass-gloss-80',
  '0.9': 'glass-gloss-90',
};

interface LiquidGlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tiltStrength?: number; // degrees, 0 disables 3D tilt
  proximityRadius?: number; // px outside bounds where prism rim begins reacting
  glowAccent?: string;
  interactive?: boolean;
  /** Optical glass frost scale: 0.9 (crystal clear) -> 0.6 (deep satin high-contrast) */
  glossiness?: OpticalGlossiness;
}

export const LiquidGlassCard: React.FC<LiquidGlassCardProps> = ({
  children,
  className,
  tiltStrength = 5.5,
  proximityRadius = 110,
  interactive = true,
  glossiness = '0.7',
  style,
  ...rest
}) => {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || !interactive) return;

    return registerLiquidGlassCard(el, { tiltStrength, proximityRadius });
  }, [interactive, proximityRadius, tiltStrength]);

  return (
    <div
      ref={cardRef}
      style={style}
      className={cn(
        'liquid-glass-surface rounded-[26px]',
        GLOSSINESS_CLASS[glossiness],
        className
      )}
      {...rest}
    >
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
};
