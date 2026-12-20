"use client";

import React, { useEffect, useState } from "react";

interface ConfettiBurstProps {
  burstKey: number;
  durationMs?: number;
}

export function ConfettiBurst({
  burstKey,
  durationMs = 5200,
}: ConfettiBurstProps) {
  const [visibleKey, setVisibleKey] = useState<number>(0);

  useEffect(() => {
    if (burstKey <= 0) return;
    const showTimer = setTimeout(() => {
      setVisibleKey(burstKey);
    }, 0);
    const hideTimer = setTimeout(() => {
      setVisibleKey((cur) => (cur === burstKey ? 0 : cur));
    }, durationMs);
    return () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
    };
  }, [burstKey, durationMs]);

  if (!visibleKey) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-x-0 bottom-0 z-[100] pointer-events-none overflow-hidden flex items-end justify-center"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={visibleKey}
        src={`/confetti.svg?burst=${visibleKey}`}
        alt=""
        className="w-[108%] sm:w-full max-w-[1120px] max-w-none sm:max-w-[1120px] h-auto block select-none"
      />
    </div>
  );
}
