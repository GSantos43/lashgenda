"use client";

import React from "react";

interface FallingGlowSpec {
  id: string;
  left: string;
  size: number;
  duration: string;
  delay: string;
  drift: string;
  twinkle: string;
  twinkleDelay: string;
  opacity: number;
  tone: "gold" | "rose" | "champagne";
  star?: boolean;
}

// Balanced metallic gold / rose-gold / champagne glow over light pastel background
const GLOW_STYLES: Record<
  FallingGlowSpec["tone"],
  { gradient: string; mid: string; aura: string; ray: string }
> = {
  gold: {
    gradient:
      "radial-gradient(circle, #ffffff 0%, rgba(242, 194, 108, 0.85) 28%, rgba(202, 146, 56, 0.36) 56%, transparent 75%)",
    mid: "#f2c472",
    aura: "rgba(202, 146, 56, 0.56)",
    ray: "rgba(206, 152, 66, 0.66)",
  },
  rose: {
    gradient:
      "radial-gradient(circle, #ffffff 0%, rgba(238, 164, 190, 0.82) 28%, rgba(198, 108, 140, 0.34) 56%, transparent 75%)",
    mid: "#ee9eb9",
    aura: "rgba(198, 108, 140, 0.52)",
    ray: "rgba(204, 118, 148, 0.62)",
  },
  champagne: {
    gradient:
      "radial-gradient(circle, #ffffff 0%, rgba(236, 190, 140, 0.8) 28%, rgba(186, 134, 82, 0.3) 56%, transparent 75%)",
    mid: "#e8bc8a",
    aura: "rgba(186, 134, 82, 0.48)",
    ray: "rgba(194, 144, 92, 0.58)",
  },
};

const FALLING_GLOWS: FallingGlowSpec[] = [
  // Delicate hero star sparkles
  { id: "g1", left: "7%", size: 13, duration: "12.2s", delay: "-1.6s", drift: "16px", twinkle: "2.5s", twinkleDelay: "-0.3s", opacity: 0.78, tone: "gold", star: true },
  { id: "g2", left: "21%", size: 12, duration: "13.6s", delay: "-6.4s", drift: "-14px", twinkle: "2.8s", twinkleDelay: "-1.4s", opacity: 0.72, tone: "champagne", star: true },
  { id: "g3", left: "39%", size: 11, duration: "14.4s", delay: "-10.2s", drift: "13px", twinkle: "2.6s", twinkleDelay: "-0.8s", opacity: 0.64, tone: "gold", star: true },
  { id: "g4", left: "63%", size: 12, duration: "13.2s", delay: "-3.8s", drift: "-14px", twinkle: "2.4s", twinkleDelay: "-1.7s", opacity: 0.7, tone: "rose", star: true },
  { id: "g5", left: "79%", size: 13, duration: "12.0s", delay: "-8.5s", drift: "-16px", twinkle: "2.3s", twinkleDelay: "-0.6s", opacity: 0.78, tone: "gold", star: true },
  { id: "g6", left: "91%", size: 14, duration: "12.8s", delay: "-2.9s", drift: "-14px", twinkle: "2.7s", twinkleDelay: "-1.2s", opacity: 0.8, tone: "rose", star: true },
  { id: "g7", left: "14%", size: 11, duration: "15.0s", delay: "-11.8s", drift: "15px", twinkle: "2.9s", twinkleDelay: "-0.2s", opacity: 0.7, tone: "rose", star: true },

  // Soft ambient glow orbs
  { id: "g8", left: "4%", size: 8, duration: "15.4s", delay: "-5.1s", drift: "10px", twinkle: "2.6s", twinkleDelay: "-0.9s", opacity: 0.66, tone: "gold" },
  { id: "g9", left: "16%", size: 9, duration: "14.8s", delay: "-0.8s", drift: "-12px", twinkle: "3.0s", twinkleDelay: "-1.5s", opacity: 0.64, tone: "champagne" },
  { id: "g10", left: "29%", size: 7, duration: "16.2s", delay: "-9.3s", drift: "12px", twinkle: "2.7s", twinkleDelay: "-0.5s", opacity: 0.6, tone: "rose" },
  { id: "g11", left: "47%", size: 8, duration: "15.8s", delay: "-4.4s", drift: "-10px", twinkle: "3.1s", twinkleDelay: "-1.8s", opacity: 0.56, tone: "gold" },
  { id: "g12", left: "56%", size: 8, duration: "14.6s", delay: "-12.6s", drift: "12px", twinkle: "2.8s", twinkleDelay: "-0.4s", opacity: 0.6, tone: "champagne" },
  { id: "g13", left: "70%", size: 9, duration: "13.9s", delay: "-7.2s", drift: "14px", twinkle: "2.5s", twinkleDelay: "-1.1s", opacity: 0.68, tone: "gold" },
  { id: "g14", left: "76%", size: 7, duration: "16.0s", delay: "-1.9s", drift: "-11px", twinkle: "2.9s", twinkleDelay: "-2.0s", opacity: 0.64, tone: "rose" },
  { id: "g15", left: "85%", size: 8, duration: "14.3s", delay: "-10.8s", drift: "-12px", twinkle: "2.6s", twinkleDelay: "-0.7s", opacity: 0.7, tone: "champagne" },
  { id: "g16", left: "95%", size: 8, duration: "15.1s", delay: "-6.0s", drift: "-10px", twinkle: "2.4s", twinkleDelay: "-1.3s", opacity: 0.7, tone: "gold" },
  { id: "g17", left: "34%", size: 6, duration: "16.8s", delay: "-13.5s", drift: "10px", twinkle: "2.8s", twinkleDelay: "-0.6s", opacity: 0.58, tone: "champagne" },
  { id: "g18", left: "66%", size: 6, duration: "16.4s", delay: "-14.2s", drift: "-10px", twinkle: "2.7s", twinkleDelay: "-1.6s", opacity: 0.62, tone: "gold" },
];

export function LinktreeSparklePattern() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none fixed sm:absolute inset-0 h-[100lvh] sm:h-auto overflow-hidden sm:rounded-2xl z-0 bg-cover bg-top bg-no-repeat"
      style={{
        backgroundImage: "url('/linktree-bg.jpg?v=2')",
        contain: "strict",
      }}
    >
      {FALLING_GLOWS.map((glow) => {
        const palette = GLOW_STYLES[glow.tone];
        return (
          <span
            key={glow.id}
            className="linktree-glow"
            style={
              {
                left: glow.left,
                width: `${glow.size}px`,
                height: `${glow.size}px`,
                "--glow-duration": glow.duration,
                "--glow-delay": glow.delay,
                "--glow-drift": glow.drift,
                "--glow-opacity": String(glow.opacity),
              } as React.CSSProperties
            }
          >
            <span
              className={`linktree-glow-inner${glow.star ? " linktree-glow-star" : ""}`}
              style={
                {
                  background: palette.gradient,
                  "--glow-twinkle": glow.twinkle,
                  "--glow-twinkle-delay": glow.twinkleDelay,
                  "--glow-mid": palette.mid,
                  "--glow-aura": palette.aura,
                  "--glow-ray": palette.ray,
                } as React.CSSProperties
              }
            >
              <span className="linktree-glow-core" />
            </span>
          </span>
        );
      })}
    </div>
  );
}
