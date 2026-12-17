import { useEffect, useRef } from 'react';
import './Snowfall.css';

type Flake = { x: number; y: number; vx: number; vy: number; size: number; alpha: number; angle: number; spin: number; phase: number; glow: boolean };
type SnowSurface = { element: Text; rect: DOMRect; bins: number[] };
type Puff = { x: number; y: number; vx: number; vy: number; life: number; size: number };
const random = (min: number, max: number) => min + Math.random() * (max - min);

function makeFlake(width: number, height: number, startAnywhere = false): Flake {
  const size = Math.random() < .045 ? random(4.5, 7.5) : Math.random() < .3 ? random(2.2, 3.8) : random(1.2, 2.5);
  return { x: random(-8, width + 8), y: startAnywhere ? random(0, height) : random(-height * .25, -4), vx: random(-.25, .25), vy: random(.55, 1.2) * (1.2 + size * .16), size, alpha: random(.35, .9), angle: random(0, Math.PI * 2), spin: random(-.018, .018), phase: random(0, 6.28), glow: size > 3.5 };
}

export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !context) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    let frame = 0;
    let previousTime = 0;
    let surfaceScanAt = 0;
    let wind = 0;
    let windTarget = random(-.24, .24);
    let nextWindChange = 0;
    let pointerX = -1000;
    let pointerY = -1000;
    let flakes: Flake[] = [];
    const puffs: Puff[] = [];
    const surfaces: SnowSurface[] = [];
    const surfaceCache = new WeakMap<Text, SnowSurface[]>();
    const surfaceSelector = 'h1,h2,h3,h4,h5,h6,button,.sss-btn';

    const resize = () => {
      width = window.innerWidth; height = window.innerHeight; dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const targetCount = reducedMotion.matches ? 24 : Math.min(240, Math.max(90, Math.round(width * height / 6200)));
      flakes = Array.from({ length: targetCount }, () => makeFlake(width, height, true));
    };

    const scanSurfaces = () => {
      const active: SnowSurface[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (!(node instanceof Text) || !node.parentElement?.closest(surfaceSelector)) continue;
        const computed = getComputedStyle(node.parentElement);
        if (computed.display === 'none' || computed.visibility === 'hidden') continue;
        let chars = surfaceCache.get(node);
        if (!chars) { chars = []; surfaceCache.set(node, chars); }
        for (let index = 0; index < node.length; index++) {
          if (/\s/.test(node.data[index] ?? '')) continue;
          const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width < .5 || rect.height < 5 || rect.bottom < 0 || rect.top > height) continue;
          let surface = chars[index];
          if (!surface) { surface = { element: node, rect, bins: [] }; chars[index] = surface; }
          surface.rect = rect;
          const count = Math.max(1, Math.ceil(rect.width / 2));
          if (surface.bins.length !== count) surface.bins = Array.from({ length: count }, () => 0);
          active.push(surface);
        }
      }
      surfaces.splice(0, surfaces.length, ...active);
    };

    const onPointerMove = (event: PointerEvent) => { pointerX = event.clientX; pointerY = event.clientY; };
    const clearPointer = () => { pointerX = -1000; pointerY = -1000; };

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (reducedMotion.matches) { context.clearRect(0, 0, width, height); return; }
      const dt = Math.min((time - (previousTime || time)) / 16.67, 2.2);
      previousTime = time;
      if (time > nextWindChange) { windTarget = random(-.42, .42); nextWindChange = time + random(3500, 8500); }
      wind += (windTarget - wind) * .003 * dt;
      if (time > surfaceScanAt) { scanSurfaces(); surfaceScanAt = time + 650; }
      context.clearRect(0, 0, width, height);

      for (let i = flakes.length - 1; i >= 0; i--) {
        const f = flakes[i];
        if (!f) continue;
        f.phase += .018 * dt; f.vx += (wind + Math.sin(f.phase) * .035 - f.vx) * .012 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt; f.angle += f.spin * dt;
        const nearPointer = Math.hypot(f.x - pointerX, f.y - pointerY) < 45;
        if (nearPointer) {
          const dx = f.x - pointerX || random(-1, 1); const dy = f.y - pointerY || random(-1, 1); const dist = Math.max(1, Math.hypot(dx, dy));
          f.vx += (dx / dist) * .8; f.vy -= .35;
          if (Math.random() < .08) puffs.push({ x:f.x, y:f.y, vx:random(-1.8,1.8), vy:random(-2.2,-.2), life:1, size:random(1,2.5) });
        }
        let settled = false;
        for (const surface of surfaces) {
          const r = surface.rect;
          if (f.x >= r.left - f.size * .5 && f.x <= r.right + f.size * .5 && f.y <= r.top + f.vy && f.y + f.vy >= r.top - 1 && r.top > 0 && r.top < height - 20) {
            const bin = Math.max(0, Math.min(surface.bins.length - 1, Math.floor((f.x - r.left) / r.width * surface.bins.length)));
            surface.bins[bin] = Math.min(11, (surface.bins[bin] ?? 0) + random(.45, 1.25));
            settled = true; break;
          }
        }
        if (settled || f.y > height + 10 || f.x < -20 || f.x > width + 20) { flakes[i] = makeFlake(width, height); continue; }
        context.save(); context.translate(f.x, f.y); context.rotate(f.angle); context.globalAlpha = f.alpha;
        if (f.glow) { context.shadowColor = 'rgba(225,244,255,.9)'; context.shadowBlur = f.size * 2; }
        context.fillStyle = '#fff'; context.fillRect(-f.size / 2, -f.size / 2, f.size, f.size); context.restore();
      }

      for (const surface of surfaces) {
        const r = surface.rect;
        if (r.top < -10 || r.top > height + 10) continue;
        const binW = r.width / surface.bins.length;
        for (let i = 0; i < surface.bins.length; i++) {
          const depth = surface.bins[i] ?? 0;
          if (depth < .25) continue;
          const x = r.left + i * binW;
          context.fillStyle = `rgba(255,255,255,${Math.min(.95, .56 + depth * .06)})`;
          context.beginPath(); context.moveTo(x, r.top + 1);
          context.lineTo(x, r.top - depth);
          context.lineTo(x + binW * .35, r.top - depth - random(0,.7));
          context.lineTo(x + binW, r.top - Math.max(0, depth - random(0,.6)));
          context.lineTo(x + binW, r.top + 1); context.closePath(); context.fill();
        }
        const brushDist = Math.abs(pointerY - r.top);
        if (pointerX >= r.left - 30 && pointerX <= r.right + 30 && brushDist < 24) {
          const center = Math.floor((pointerX - r.left) / binW);
          for (let b = Math.max(0, center - 8); b < Math.min(surface.bins.length, center + 9); b++) {
            const distance = Math.abs(b - center); const amount = Math.max(0, (1 - distance / 9) * .55);
            const depthAtBin = surface.bins[b] ?? 0;
            if (depthAtBin > 0 && Math.random() < .24) puffs.push({ x:r.left + b * binW, y:r.top - depthAtBin, vx:random(-2.1,2.1), vy:random(-2.5,-.3), life:1, size:random(1,3) });
            surface.bins[b] = Math.max(0, depthAtBin - amount * dt);
          }
        }
      }
      for (let i=puffs.length-1;i>=0;i--) { const p=puffs[i]; if (!p) continue; p.x+=p.vx*dt; p.y+=p.vy*dt; p.vy+=.06*dt; p.life-=.025*dt; context.globalAlpha=Math.max(0,p.life); context.fillStyle='#fff'; context.fillRect(p.x,p.y,p.size,p.size); if(p.life<=0)puffs.splice(i,1); }
      context.globalAlpha=1;
    };

    resize(); scanSurfaces();
    window.addEventListener('resize', resize); window.addEventListener('scroll', scanSurfaces, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true }); window.addEventListener('pointerleave', clearPointer);
    const observer = new MutationObserver(() => { surfaceScanAt = 0; }); observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const motionChange = () => resize(); reducedMotion.addEventListener('change', motionChange);
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); reducedMotion.removeEventListener('change', motionChange); window.removeEventListener('resize', resize); window.removeEventListener('scroll', scanSurfaces); window.removeEventListener('pointermove', onPointerMove); window.removeEventListener('pointerleave', clearPointer); };
  }, []);

  return <div className="sss-snowfall" aria-hidden="true"><canvas ref={canvasRef} className="sss-snow-canvas" /><span className="sss-winterflake sss-winterflake-one">❄</span><span className="sss-winterflake sss-winterflake-two">❄</span></div>;
}
