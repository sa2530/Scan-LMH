import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Clock, FileCheck, Package, Zap, Mail } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import CountUp from '@/components/CountUp';
import Sparkline from '@/components/Sparkline';
import Balloons from '@/components/Balloons';
import { cn, KIND_STYLE } from '@/lib/utils';

const ICONS = { package: Package, clock: Clock, 'file-check': FileCheck };
const MCard = motion.create(Card);

function KindIcon({ kind, className }) {
  const Icon = ICONS[KIND_STYLE[kind]?.icon] ?? Mail;
  return <Icon className={className} aria-hidden="true" />;
}

// การ์ดเข้ามาทีละใบแบบสปริง (ลดการเคลื่อนไหว = ไม่เด้ง)
function useEnter(reduce, i) {
  return reduce
    ? { initial: false }
    : {
        initial: { opacity: 0, y: 36, scale: 0.94 },
        animate: { opacity: 1, y: 0, scale: 1 },
        transition: { type: 'spring', stiffness: 240, damping: 20, delay: 0.08 * i },
      };
}

function Tile({ i, reduce, className, children, ...rest }) {
  return <MCard className={className} {...useEnter(reduce, i)} {...rest}>{children}</MCard>;
}

function MailCard({ m }) {
  return (
    <article
      className={cn('glass rounded-2xl p-5', m.urgent && 'amber-glow')}
      aria-label={m.subject}
    >
      <div className="flex flex-wrap items-center gap-2">
        {m.urgent && <Badge variant="amber"><Zap className="size-3" aria-hidden="true" />ด่วน</Badge>}
        <Badge variant="secondary"><KindIcon kind={m.kind} className="size-3" />{m.kind}</Badge>
        <Badge variant={m.status === 'ทำแล้ว' ? 'done' : 'outline'}>{m.status}</Badge>
        <span className="ml-auto text-xs text-muted-foreground">{m.received_label}</span>
      </div>
      <h4 className="mt-3 text-base font-bold leading-snug">{m.subject}</h4>
      <p className="mt-1 text-sm text-muted-foreground">{m.summary}</p>
      {m.reasons.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {m.reasons.map((r) => (
            <li key={r}><Badge variant="amber" className="font-medium">{r}</Badge></li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>จาก {m.from}</span>
        {m.vessel && <span>{m.vessel} {m.voyage}</span>}
        {m.links.map((l) => <Badge key={l} variant="secondary" className="font-medium">{l}</Badge>)}
      </div>
    </article>
  );
}

export default function App() {
  const reduce = useReducedMotion();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [kind, setKind] = useState(null);

  useEffect(() => {
    fetch('/api/emails-today')
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(setData)
      .catch(() => setError(true));
  }, []);

  const urgent = useMemo(() => (data ? data.items.filter((m) => m.urgent) : []), [data]);
  const list = useMemo(() => (data ? data.items.filter((m) => !kind || m.kind === kind) : []), [data, kind]);
  const toggle = (k) => setKind((cur) => (k == null || cur === k ? null : k));

  return (
    <>
      <div className="mesh-bg" aria-hidden="true" />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
        <a href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
          <ArrowLeft className="size-4" aria-hidden="true" /> Shipping Ops Portal
        </a>

        {error && (
          <p className="glass mt-6 rounded-2xl p-6">อ่านข้อมูลจากโฟลเดอร์ data ไม่ได้ ตรวจว่าเซิร์ฟเวอร์ทำงานอยู่</p>
        )}
        {!data && !error && <p className="mt-8 text-muted-foreground">กำลังอ่านข้อมูล…</p>}

        {data && (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Hero */}
            <Tile i={0} reduce={reduce} className="relative overflow-hidden p-7 sm:p-9 lg:col-span-7">
              <div className="flex items-center gap-2">
                <Badge variant="amber">DEMO</Badge>
                <span className="text-sm text-muted-foreground">ข้อมูลชุดฝึกในโฟลเดอร์ data</span>
              </div>
              <p className="mt-5 text-lg font-medium text-muted-foreground">สวัสดี · วันนี้ {data.as_of_label}</p>
              <h1 className="mt-1 text-4xl font-bold leading-tight tracking-tight text-brand-dark sm:text-5xl dark:text-primary">
                สรุปอีเมลวันนี้
              </h1>
              <div className="mt-6 flex items-end gap-3">
                <span className="text-7xl font-bold leading-none text-primary sm:text-8xl"><CountUp value={data.total} /></span>
                <span className="pb-2 text-base font-semibold">ฉบับ<br /><span className="text-sm font-normal text-muted-foreground">จดหมายงานใน {data.window_days} วันล่าสุด</span></span>
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <Badge variant="secondary">วันนี้ <b><CountUp value={data.today_count} /></b> ฉบับ</Badge>
                <Badge variant="outline">ยังไม่เสร็จ <b><CountUp value={data.open_count} /></b></Badge>
                <Badge variant="amber"><Zap className="size-3" aria-hidden="true" />ด่วน <b><CountUp value={data.urgent_count} /></b></Badge>
              </div>
              {/* สัดส่วนแต่ละประเภท */}
              <div className="mt-6" role="img" aria-label={data.kinds.map((k) => `${k.kind} ${Math.round(k.share * 100)}%`).join(' ')}>
                <div className="flex h-3 overflow-hidden rounded-full bg-chip">
                  {data.kinds.map((k) => (
                    <motion.div
                      key={k.kind}
                      style={{ background: KIND_STYLE[k.kind].color, transformOrigin: 'left' }}
                      className="h-full border-r-2 border-white/60 last:border-r-0 dark:border-black/30"
                      initial={reduce ? false : { width: 0 }}
                      animate={{ width: `${k.share * 100}%` }}
                      transition={{ type: 'spring', stiffness: 120, damping: 20, delay: 0.4 }}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {data.kinds.map((k) => (
                    <span key={k.kind} className="inline-flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full" style={{ background: KIND_STYLE[k.kind].color }} />
                      {k.kind} {Math.round(k.share * 100)}%
                    </span>
                  ))}
                </div>
              </div>
            </Tile>

            {/* ลูกโป่ง 3 ประเภท */}
            <Tile i={1} reduce={reduce} className="flex flex-col p-5 lg:col-span-5">
              <CardHeader className="px-2 pt-1 pb-0">
                <CardTitle>หมวดจดหมาย</CardTitle>
                <CardDescription>ขนาดตามจำนวนจดหมาย · กดลูกโป่งเพื่อดูรายการ</CardDescription>
              </CardHeader>
              <Balloons kinds={data.kinds} selected={kind} onSelect={toggle} reduce={reduce} />
              <div className="mt-auto flex flex-wrap justify-center gap-2 pb-1">
                {data.kinds.map((k) => (
                  <Button key={k.kind} size="sm" variant={kind === k.kind ? 'default' : 'secondary'} aria-pressed={kind === k.kind} onClick={() => toggle(k.kind)}>
                    {k.kind} · {k.count}
                  </Button>
                ))}
              </div>
            </Tile>

            {/* ช่องทางด่วน ปักบนสุด */}
            <Tile i={2} reduce={reduce} className={cn('p-6 lg:col-span-12', urgent.length > 0 && 'amber-glow')}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="grid size-10 place-items-center rounded-2xl bg-amber-bg text-amber-text ring-1 ring-amber/60">
                  <Zap className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-xl font-bold leading-tight">ช่องทางด่วน</h2>
                  <p className="text-sm text-muted-foreground">มีคำว่า ด่วน · เลื่อน ETA · ตู้ใกล้หรือเกินฟรีไทม์ (เฉพาะที่ยังไม่ทำแล้ว)</p>
                </div>
                <Badge variant="amber" className="ml-auto text-sm">{urgent.length} รายการ</Badge>
              </div>
              {urgent.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">ไม่มีรายการด่วน</p>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {urgent.map((m) => <MailCard key={m.id} m={m} />)}
                </div>
              )}
            </Tile>

            {/* การ์ดประเภท */}
            {data.kinds.map((k, idx) => (
              <Tile
                key={k.kind}
                i={3 + idx}
                reduce={reduce}
                className={cn('p-0 lg:col-span-4', kind === k.kind && 'ring-2 ring-primary')}
              >
                <button
                  type="button"
                  onClick={() => toggle(k.kind)}
                  aria-pressed={kind === k.kind}
                  className="flex w-full cursor-pointer flex-col gap-4 rounded-3xl p-6 text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="grid size-11 place-items-center rounded-2xl text-white" style={{ background: KIND_STYLE[k.kind].color }}>
                      <KindIcon kind={k.kind} className="size-5" />
                    </span>
                    {k.urgent > 0 && <Badge variant="amber"><Zap className="size-3" aria-hidden="true" />ด่วน {k.urgent}</Badge>}
                  </div>
                  <div>
                    <div className="text-lg font-bold">{k.kind}</div>
                    <div className="text-sm text-muted-foreground">วันนี้ {k.today} · ยังไม่เสร็จ {k.open}</div>
                  </div>
                  <div className="flex items-end justify-between">
                    <span className="text-5xl font-bold leading-none text-primary"><CountUp value={k.count} /></span>
                    <Sparkline daily={k.daily} days={data.days} color={KIND_STYLE[k.kind].color} />
                  </div>
                </button>
              </Tile>
            ))}

            {/* รายการจดหมาย */}
            <Tile i={6} reduce={reduce} className="p-6 lg:col-span-12">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-bold">รายการจดหมาย</h2>
                <span className="text-sm text-muted-foreground">{kind ? `ประเภท ${kind}` : 'ทุกประเภท'} · {list.length} ฉบับ · ของด่วนอยู่บนสุด</span>
                {kind && <Button size="sm" variant="ghost" onClick={() => setKind(null)}>ล้างตัวกรอง</Button>}
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2" aria-live="polite">
                {list.map((m) => <MailCard key={m.id} m={m} />)}
              </div>
            </Tile>
          </div>
        )}

        {data && <p className="mt-8 text-center text-xs text-muted-foreground">ข้อมูล: {data.source}</p>}
      </main>
    </>
  );
}
