import { useEffect } from "react";

let started = false;

export function BreakSound() {
  useEffect(() => {
    if (started) return;
    started = true;
    const audio = new Audio("/break.mp3");
    audio.volume = 0.7;
    const play = () => {
      void audio.play().catch(() => {
        const unlock = () => {
          audio.currentTime = 0;
          void audio.play().catch(() => {});
        };
        window.addEventListener("pointerdown", unlock, { once: true });
        window.addEventListener("keydown", unlock, { once: true });
      });
    };
    play();
  }, []);
  return null;
}
