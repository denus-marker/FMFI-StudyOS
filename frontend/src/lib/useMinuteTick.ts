import { useEffect, useState } from 'react';

export function useMinuteTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const update = () => setTick((v) => v + 1);
    const timer = setInterval(update, 60_000);
    const visible = () => {
      if (document.visibilityState === 'visible') update();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  return tick;
}
