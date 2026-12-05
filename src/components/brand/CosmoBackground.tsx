import React, { useEffect, useRef } from 'react';

interface CosmoBackgroundProps {
  isDark?: boolean;
}

export const CosmoBackground: React.FC<CosmoBackgroundProps> = React.memo(({ isDark = true }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isDark) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let resizeTimer: number | null = null;

    // Draw a crisp static starfield once (0% ongoing CPU/GPU cost vs 60fps rAF loop)
    const drawStars = () => {
      const width = (canvas.width = window.innerWidth);
      const height = (canvas.height = window.innerHeight);
      ctx.clearRect(0, 0, width, height);

      const starCount = Math.min(120, Math.floor((width * height) / 14000));
      for (let i = 0; i < starCount; i++) {
        const x = Math.random() * width;
        const y = Math.random() * height;
        const size = Math.random() * 1.4 + 0.4;
        const alpha = Math.random() * 0.55 + 0.15;
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawStars();

    const handleResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(drawStars, 200);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (resizeTimer) window.clearTimeout(resizeTimer);
    };
  }, [isDark]);

  if (!isDark) {
    return (
      <div
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 10% 0%, rgba(129, 140, 248, 0.10) 0%, transparent 48%), radial-gradient(circle at 90% 50%, rgba(56, 189, 248, 0.08) 0%, transparent 45%), #f8fafc',
        }}
      />
    );
  }

  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 12% 0%, rgba(139, 92, 246, 0.12) 0%, transparent 48%), radial-gradient(circle at 88% 55%, rgba(6, 182, 212, 0.10) 0%, transparent 45%), radial-gradient(circle at 35% 100%, rgba(236, 72, 153, 0.06) 0%, transparent 40%), #07080d',
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 opacity-45" />
    </div>
  );
});
