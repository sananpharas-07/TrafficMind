import { useState, type ReactNode } from 'react';

interface TiltCardProps {
  children: ReactNode;
  className?: string;
  intensity?: number;
}

export default function TiltCard({
  children,
  className = '',
  intensity = 5,
}: TiltCardProps) {
  const [transform, setTransform] = useState(
    'perspective(900px) rotateX(0deg) rotateY(0deg)'
  );

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * intensity * 2;
    const rotX = (0.5 - py) * intensity * 2;
    setTransform(
      `perspective(900px) translateY(-4px) translateZ(8px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`
    );
  };

  const handleLeave = () => {
    setTransform('perspective(900px) translateY(0px) translateZ(0px) rotateX(0deg) rotateY(0deg)');
  };

  return (
    <div
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ transform }}
      className={`tilt-card ${className}`}
    >
      {children}
    </div>
  );
}
