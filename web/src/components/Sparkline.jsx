import { motion, useReducedMotion } from 'framer-motion';
import { shortDate } from '@/lib/utils';

// แท่งเล็ก จำนวนรายวัน 7 วัน (วันสุดท้าย = วันอ้างอิง)
export default function Sparkline({ daily, days, color }) {
  const reduce = useReducedMotion();
  const max = Math.max(1, ...daily);
  const label = daily.map((n, i) => `${shortDate(days[i])}: ${n}`).join(', ');
  return (
    <svg viewBox="0 0 112 40" className="h-10 w-28" role="img" aria-label={`จำนวนรายวัน ${label}`}>
      {daily.map((n, i) => {
        const h = Math.max(3, (n / max) * 34);
        const last = i === daily.length - 1;
        return (
          <motion.rect
            key={i}
            x={i * 16 + 2}
            width="11"
            rx="3"
            y={38 - h}
            height={h}
            fill={color}
            opacity={n === 0 ? 0.22 : last ? 1 : 0.55}
            style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }}
            initial={reduce ? false : { scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ type: 'spring', stiffness: 220, damping: 20, delay: 0.3 + i * 0.05 }}
          >
            <title>{`${shortDate(days[i])}: ${n} ฉบับ`}</title>
          </motion.rect>
        );
      })}
    </svg>
  );
}
