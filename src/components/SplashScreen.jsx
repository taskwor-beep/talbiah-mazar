import React, { useEffect, useState } from 'react';

function StarSparkle({ className = '' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4L12 0Z"
        fill="url(#mazarGoldSpark)"
      />
      <defs>
        <linearGradient id="mazarGoldSpark" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function SplashScreen({ onFinish }) {
  const [exiting, setExiting] = useState(false);
  const [canSkip, setCanSkip] = useState(false);

  useEffect(() => {
    const skipTimer = setTimeout(() => setCanSkip(true), 800);
    const exitTimer = setTimeout(() => setExiting(true), 2250);
    const doneTimer = setTimeout(() => {
      if (onFinish) onFinish();
    }, 2700);

    return () => {
      clearTimeout(skipTimer);
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, [onFinish]);

  const handleSkip = () => {
    if (!canSkip || exiting) return;
    setExiting(true);
    setTimeout(() => {
      if (onFinish) onFinish();
    }, 420);
  };

  return (
    <div
      onClick={handleSkip}
      dir="rtl"
      className={`fixed inset-0 z-[9999] bg-[#07090C] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer ${
        exiting ? 'animate-mazar-splash-exit pointer-events-none' : ''
      }`}
    >
      {/* Radial Golden Ambient Spotlight */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(245, 158, 11, 0.22) 0%, rgba(234, 88, 12, 0.08) 32%, rgba(7, 9, 12, 0.98) 70%)',
        }}
      />

      {/* Ambient Floating Golden Dust Particles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <span className="animate-mazar-float absolute top-[20%] right-[18%] w-2 h-2 rounded-full bg-amber-300/70 blur-[0.5px]" />
        <span className="animate-mazar-float absolute top-[28%] left-[20%] w-2.5 h-2.5 rounded-full bg-orange-400/60 blur-[0.5px]" style={{ animationDelay: '0.6s' }} />
        <span className="animate-mazar-float absolute bottom-[26%] right-[24%] w-1.5 h-1.5 rounded-full bg-yellow-200/70" style={{ animationDelay: '1.1s' }} />
        <span className="animate-mazar-float absolute bottom-[22%] left-[22%] w-2 h-2 rounded-full bg-amber-400/60" style={{ animationDelay: '0.4s' }} />
      </div>

      {/* Central Stage */}
      <div className="relative flex flex-col items-center justify-center px-6">
        <div className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center">
          {/* Shockwave Rings */}
          <div className="animate-mazar-ring-1 absolute inset-6 rounded-full border-2 border-amber-400/50 pointer-events-none" />
          <div className="animate-mazar-ring-2 absolute inset-6 rounded-full border border-orange-400/40 pointer-events-none" />

          {/* Outer Orbital Golden Arcs */}
          <svg
            viewBox="0 0 240 240"
            className="animate-mazar-orbit absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="mazarOrbitGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FDE047" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#F59E0B" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle
              cx="120"
              cy="120"
              r="108"
              fill="none"
              stroke="url(#mazarOrbitGrad1)"
              strokeWidth="2.5"
              strokeDasharray="175 130 60 180"
              strokeLinecap="round"
            />
          </svg>

          {/* Inner Reverse Orbital Arc */}
          <svg
            viewBox="0 0 240 240"
            className="animate-mazar-orbit-reverse absolute inset-3 w-[calc(100%-1.5rem)] h-[calc(100%-1.5rem)] pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="mazarOrbitGrad2" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#FB923C" stopOpacity="0.9" />
                <stop offset="60%" stopColor="#FBBF24" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle
              cx="120"
              cy="120"
              r="98"
              fill="none"
              stroke="url(#mazarOrbitGrad2)"
              strokeWidth="2"
              strokeDasharray="110 210"
              strokeLinecap="round"
            />
          </svg>

          {/* MBC3-Style Sparkles Around Logo */}
          <StarSparkle className="animate-mazar-sparkle-1 absolute -top-1 right-6 w-6 h-6 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]" />
          <StarSparkle className="animate-mazar-sparkle-2 absolute top-6 -left-1 w-5 h-5 drop-shadow-[0_0_8px_rgba(251,146,60,0.9)]" />
          <StarSparkle className="animate-mazar-sparkle-3 absolute bottom-4 right-2 w-4 h-4 drop-shadow-[0_0_8px_rgba(254,240,138,0.9)]" />
          <StarSparkle className="animate-mazar-sparkle-4 absolute -bottom-1 left-8 w-5 h-5 drop-shadow-[0_0_8px_rgba(245,158,11,0.9)]" />

          {/* Bouncing Metallic Logo Emblem */}
          <div className="animate-mazar-bounce relative w-32 h-32 sm:w-36 sm:h-36 rounded-full p-1 bg-gradient-to-br from-yellow-300 via-amber-500 to-orange-600 shadow-[0_0_45px_rgba(245,158,11,0.45)] overflow-hidden">
            <div className="relative w-full h-full rounded-full overflow-hidden bg-[#0B0D10] ring-2 ring-amber-200/30">
              <img
                src="/logo-circle.png"
                alt="شعار مزار"
                className="w-full h-full object-cover"
              />
              {/* Diagonal Metallic Glint Sweep */}
              <div
                className="animate-mazar-sheen absolute inset-y-0 w-14 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(254,240,138,0.65) 50%, rgba(255,255,255,0) 100%)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Brand Typography */}
        <div className="text-center mt-4 space-y-1.5">
          <h1 className="animate-mazar-text-1 text-4xl sm:text-5xl font-black tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-yellow-200 via-amber-400 to-orange-500 drop-shadow-[0_4px_20px_rgba(245,158,11,0.35)]">
            مزار
          </h1>
          <p className="animate-mazar-text-2 text-sm sm:text-base font-bold text-amber-100/85">
            رفيقك الموثوق في البقاع المقدسة
          </p>
        </div>

        {/* Sleek Golden Progress Beam */}
        <div className="mt-8 w-44 sm:w-52 h-1 rounded-full bg-white/10 overflow-hidden">
          <div className="animate-mazar-progress w-full h-full rounded-full bg-gradient-to-r from-yellow-300 via-amber-500 to-orange-500 shadow-[0_0_12px_rgba(245,158,11,0.9)]" />
        </div>
      </div>
    </div>
  );
}
