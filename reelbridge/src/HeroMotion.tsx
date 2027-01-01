import { useEffect, useRef, useState } from "react";

// One silent, sub-five-second shot. Keep the full resolution still for low-data,
// background and reduced-motion visits. Never start the actual trailer here.
export function HeroMotion({ className }: { className: string }) {
  const poster = useRef<HTMLImageElement>(null);
  const motion = useRef<HTMLVideoElement>(null);
  const [enabled, enable] = useState(false);
  const [ready, show] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (
      navigator as Navigator & {
        connection?: EventTarget & { saveData?: boolean };
      }
    ).connection;
    const target = poster.current;
    if (!target || !("IntersectionObserver" in window)) return;
    let onScreen = false;
    function update() {
      if (preference.matches || connection?.saveData) {
        enable(false);
        show(false);
      } else if (onScreen && !document.hidden) {
        enable(true);
        if (motion.current && !motion.current.ended) {
          void motion.current.play().catch(() => {});
        }
      } else {
        motion.current?.pause();
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    observer.observe(target);
    preference.addEventListener("change", update);
    connection?.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <>
      <img
        ref={poster}
        className={className}
        src="/platform-night.webp"
        width="1942"
        height="810"
        alt=""
        fetchPriority="high"
      />
      {enabled && (
        <video
          aria-hidden="true"
          ref={motion}
          className={className}
          muted
          autoPlay
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          tabIndex={-1}
          src="/platform-motion.mp4"
          onPlaying={() => show(true)}
          onError={() => show(false)}
          style={{
            opacity: ready ? 1 : 0,
            transition: ready ? "opacity 250ms ease" : "none",
            pointerEvents: "none",
          }}
        />
      )}
    </>
  );
}
