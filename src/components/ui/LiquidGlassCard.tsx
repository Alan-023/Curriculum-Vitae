import React, { useRef, useEffect } from 'react';
import { cn } from '../../lib/cn';
import { registerLiquidGlassCard } from '../../lib/liquidGlassRegistry';

interface LiquidGlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tiltStrength?: number; // degrees, 0 disables 3D tilt
  proximityRadius?: number; // px outside bounds where prism rim begins reacting
  glowAccent?: string;
  interactive?: boolean;
}

export const LiquidGlassCard: React.FC<LiquidGlassCardProps> = ({
  children,
  className,
  tiltStrength = 5.5,
  proximityRadius = 110,
  interactive = true,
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
      className={cn('liquid-glass-surface rounded-[26px]', className)}
      {...rest}
    >
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
};
