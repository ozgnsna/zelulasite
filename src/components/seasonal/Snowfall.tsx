"use client";

import { useEffect, useRef } from "react";

type SoftFlake = {
  kind: "soft";
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
  opacity: number;
};

type CrystalFlake = {
  kind: "crystal";
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  phase: number;
  rotation: number;
  spin: number;
  opacity: number;
  sprite: number;
};

type Flake = SoftFlake | CrystalFlake;

const CRYSTAL_SRCS = Array.from(
  { length: 12 },
  (_, index) => `/seasonal/snowflake-${String(index + 1).padStart(2, "0")}.webp`,
);

function softCount(width: number) {
  return width < 640 ? 42 : 68;
}

function crystalCount(width: number) {
  return width < 640 ? 10 : 16;
}

function spawnSoft(width: number, height: number, anywhere: boolean): SoftFlake {
  const near = Math.random() > 0.55;
  return {
    kind: "soft",
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -12,
    r: near ? 1.6 + Math.random() * 2.4 : 0.8 + Math.random() * 1.3,
    speed: near ? 0.55 + Math.random() * 0.7 : 0.28 + Math.random() * 0.4,
    drift: 0.16 + Math.random() * 0.38,
    phase: Math.random() * Math.PI * 2,
    opacity: near ? 0.55 + Math.random() * 0.3 : 0.28 + Math.random() * 0.22,
  };
}

function spawnCrystal(width: number, height: number, anywhere: boolean): CrystalFlake {
  const near = Math.random() > 0.5;
  return {
    kind: "crystal",
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -36,
    size: near ? 26 + Math.random() * 16 : 16 + Math.random() * 10,
    speed: near ? 0.38 + Math.random() * 0.36 : 0.22 + Math.random() * 0.24,
    drift: 0.2 + Math.random() * 0.46,
    phase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.012,
    opacity: near ? 0.78 + Math.random() * 0.18 : 0.42 + Math.random() * 0.2,
    sprite: Math.floor(Math.random() * CRYSTAL_SRCS.length),
  };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(src));
    image.src = src;
  });
}

/** Gerçek kar tanesi fotoğrafları ve yumuşak kar taneleri. Tıklamayı engellemez. */
export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.matches) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let flakes: Flake[] = [];
    let crystals: HTMLImageElement[] = [];
    let frame = 0;
    let running = true;
    let cancelled = false;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      flakes = [
        ...Array.from({ length: softCount(width) }, () => spawnSoft(width, height, true)),
        ...Array.from({ length: crystalCount(width) }, () => spawnCrystal(width, height, true)),
      ];
    };

    const drawSoft = (flake: SoftFlake) => {
      const gradient = ctx.createRadialGradient(flake.x, flake.y, 0, flake.x, flake.y, flake.r * 2.1);
      gradient.addColorStop(0, `rgba(255, 255, 255, ${flake.opacity})`);
      gradient.addColorStop(0.45, `rgba(236, 244, 250, ${flake.opacity * 0.7})`);
      gradient.addColorStop(1, "rgba(168, 186, 202, 0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r * 2.1, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawCrystal = (flake: CrystalFlake) => {
      const image = crystals[flake.sprite];
      if (!image) return;
      ctx.save();
      ctx.translate(flake.x, flake.y);
      ctx.rotate(flake.rotation);
      ctx.globalAlpha = flake.opacity;
      ctx.shadowColor = "rgba(86, 108, 128, 0.38)";
      ctx.shadowBlur = 5;
      ctx.drawImage(image, -flake.size / 2, -flake.size / 2, flake.size, flake.size);
      ctx.restore();
    };

    const draw = () => {
      if (!running || cancelled) return;
      ctx.clearRect(0, 0, width, height);

      for (const flake of flakes) {
        flake.phase += 0.01;
        flake.y += flake.speed;
        flake.x += Math.sin(flake.phase) * flake.drift;

        if (flake.kind === "crystal") {
          flake.rotation += flake.spin;
          if (flake.y - flake.size > height) Object.assign(flake, spawnCrystal(width, height, false));
          if (flake.x < -40) flake.x = width + 40;
          if (flake.x > width + 40) flake.x = -40;
          drawCrystal(flake);
        } else {
          if (flake.y - flake.r > height) Object.assign(flake, spawnSoft(width, height, false));
          if (flake.x < -12) flake.x = width + 12;
          if (flake.x > width + 12) flake.x = -12;
          drawSoft(flake);
        }
      }

      frame = window.requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        window.cancelAnimationFrame(frame);
        return;
      }
      if (!running && !cancelled) {
        running = true;
        draw();
      }
    };

    const onMotionChange = () => {
      if (!motionQuery.matches) return;
      running = false;
      window.cancelAnimationFrame(frame);
      ctx.clearRect(0, 0, width, height);
    };

    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotionChange);

    Promise.all(CRYSTAL_SRCS.map(loadImage))
      .then((images) => {
        if (cancelled) return;
        crystals = images;
        draw();
      })
      .catch(() => {
        if (!cancelled) draw();
      });

    return () => {
      cancelled = true;
      running = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[55]"
    />
  );
}
