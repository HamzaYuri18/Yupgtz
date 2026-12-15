import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  duration?: number;
}

/** Compteur qui glisse de l'ancienne valeur vers la nouvelle, et s'arrête sur la valeur exacte. */
const AnimatedNumber: React.FC<AnimatedNumberProps> = ({ value, decimals = 0, duration = 800 }) => {
  const [display, setDisplay] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = value;
      setDisplay(value);
      return;
    }
    const from = current.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min((now - start) / duration, 1));
      current.current = t === 1 ? value : from + (value - from) * (1 - Math.pow(1 - t, 4));
      setDisplay(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return (
    <span className="tabular-nums">
      {display.toLocaleString('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
    </span>
  );
};

export default AnimatedNumber;
