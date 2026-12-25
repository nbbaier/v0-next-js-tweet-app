"use client";

import type confetti from "canvas-confetti";
import { useReducedMotion } from "framer-motion";
import { useEffect } from "react";

export function Confetti() {
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (shouldReduceMotion) {
      return;
    }

    let cancelled = false;
    let stop: (() => void) | undefined;

    import("canvas-confetti")
      .then(({ default: fire }) => {
        if (!cancelled) {
          stop = startConfetti(fire);
        }
      })
      .catch(() => {
        // The completion message still works if the chunk fails to load.
      });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [shouldReduceMotion]);

  return null;
}

function startConfetti(fire: typeof confetti) {
  const duration = 3000;
  const animationEnd = Date.now() + duration;
  const defaults = { spread: 360, startVelocity: 30, ticks: 60, zIndex: 0 };

  function randomInRange(min: number, max: number) {
    return Math.random() * (max - min) + min;
  }

  const interval = setInterval(() => {
    const timeLeft = animationEnd - Date.now();

    if (timeLeft <= 0) {
      clearInterval(interval);
      return;
    }

    const particleCount = 50 * (timeLeft / duration);

    // Fire confetti from two different positions
    fire({
      ...defaults,
      origin: { x: randomInRange(0.1, 0.3), y: Math.random() - 0.2 },
      particleCount,
    });
    fire({
      ...defaults,
      origin: { x: randomInRange(0.7, 0.9), y: Math.random() - 0.2 },
      particleCount,
    });
  }, 250);

  return () => clearInterval(interval);
}
