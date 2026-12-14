import { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';

// ตัวเลขวิ่งขึ้น ถ้าขอลดการเคลื่อนไหวจะโชว์ค่าสุดท้ายทันที
export default function CountUp({ value, duration = 1.1 }) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(reduce ? value : 0);

  useEffect(() => {
    if (reduce) { setN(value); return undefined; }
    const c = animate(0, value, { duration, ease: 'easeOut', onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [value, duration, reduce]);

  return <span className="tabular-nums">{n}</span>;
}
