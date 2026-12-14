import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Html } from '@react-three/drei';
import * as THREE from 'three';
import { KIND_STYLE } from '@/lib/utils';

const AMBER = '#C9A227';

function Balloon({ kind, radius, angle, orbitR, selected, onSelect, reduce, labelRefs, index }) {
  const lift = useRef();
  const ring = useRef();
  const holder = useRef();
  const [hover, setHover] = useState(false);
  const color = KIND_STYLE[kind.kind]?.color ?? '#0054A6';
  const pos = useMemo(() => [Math.cos(angle) * orbitR, Math.sin(angle * 2) * 0.35, Math.sin(angle) * orbitR], [angle, orbitR]);
  const scale = selected ? 1.1 : 1;

  useFrame((state, dt) => {
    if (!lift.current) return;
    const target = hover ? 0.28 : 0;
    lift.current.position.y = reduce ? target : THREE.MathUtils.damp(lift.current.position.y, target, 6, dt);
    if (ring.current && !reduce) ring.current.rotation.z += dt * 0.6;
    // ลูกโป่งที่โคจรไปด้านหลังให้ป้ายจางลง
    const el = labelRefs.current[index];
    if (el && holder.current) {
      const z = holder.current.getWorldPosition(new THREE.Vector3()).z;
      el.style.opacity = z > -0.8 ? '1' : '0.18';
    }
  });

  const body = (
    <group
      ref={lift}
      scale={scale}
      onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}
      onClick={(e) => { e.stopPropagation(); onSelect(kind.kind); }}
    >
      <mesh scale={[1, 1.12, 1]}>
        <sphereGeometry args={[radius, 48, 48]} />
        <meshPhysicalMaterial
          color={color}
          roughness={0.28}
          clearcoat={0.8}
          clearcoatRoughness={0.25}
          emissive={color}
          emissiveIntensity={selected ? 0.35 : hover ? 0.22 : 0.08}
        />
      </mesh>
      {/* ปมลูกโป่งและสาย */}
      <mesh position={[0, -radius * 1.12 - 0.05, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.09, 0.16, 16]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      <mesh position={[0, -radius * 1.12 - 0.55, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.9, 6]} />
        <meshBasicMaterial color={color} transparent opacity={0.45} />
      </mesh>
      {kind.urgent > 0 && (
        <mesh ref={ring} rotation={[Math.PI / 2.3, 0, 0]}>
          <torusGeometry args={[radius * 1.28, 0.028, 12, 72]} />
          <meshBasicMaterial color={AMBER} />
        </mesh>
      )}
      <Html center position={[0, 0, radius * 0.2]} style={{ pointerEvents: 'none' }} zIndexRange={[5, 0]}>
        <div ref={(el) => { labelRefs.current[index] = el; }} className="text-center text-white select-none" style={{ textShadow: '0 1px 6px rgba(0,0,0,.45)' }}>
          <div className="text-2xl font-bold leading-none tabular-nums">{kind.count}</div>
          <div className="mt-1 text-[11px] font-semibold whitespace-nowrap">{kind.kind}</div>
        </div>
      </Html>
    </group>
  );

  return (
    <group ref={holder} position={pos}>
      {reduce ? body : (
        <Float speed={1.5 + index * 0.2} rotationIntensity={0.12} floatIntensity={0.7} floatingRange={[-0.12, 0.12]}>
          {body}
        </Float>
      )}
    </group>
  );
}

function Scene({ kinds, selected, onSelect, reduce }) {
  const orbit = useRef();
  const labelRefs = useRef([]);
  const max = Math.max(1, ...kinds.map((k) => k.count));

  useFrame((_, dt) => {
    if (orbit.current && !reduce) orbit.current.rotation.y += dt * 0.22;
  });

  return (
    <>
      <ambientLight intensity={0.95} />
      <hemisphereLight args={['#ffffff', '#6f9fd8', 0.9]} />
      <directionalLight position={[3, 5, 4]} intensity={1.3} />
      <directionalLight position={[-4, -1, 2]} intensity={0.45} color="#9cc4f2" />
      <group ref={orbit}>
        {kinds.map((k, i) => (
          <Balloon
            key={k.kind}
            kind={k}
            index={i}
            angle={(i / kinds.length) * Math.PI * 2 + Math.PI / 2}
            orbitR={2.1}
            radius={0.5 + 0.42 * Math.sqrt(k.count / max)}
            selected={selected === k.kind}
            onSelect={onSelect}
            reduce={reduce}
            labelRefs={labelRefs}
          />
        ))}
      </group>
    </>
  );
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function Balloons({ kinds, selected, onSelect, reduce }) {
  const ok = useMemo(hasWebGL, []);
  if (!ok) return null; // ไม่มี WebGL: ใช้ปุ่มประเภทด้านล่างแทน
  return (
    <div className="h-72 w-full sm:h-80" aria-hidden="true">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 1.1, 8.6], fov: 40 }}
        frameloop={reduce ? 'demand' : 'always'}
        onPointerMissed={() => onSelect(null)}
      >
        <Scene kinds={kinds} selected={selected} onSelect={onSelect} reduce={reduce} />
      </Canvas>
    </div>
  );
}
