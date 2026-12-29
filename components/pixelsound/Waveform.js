import { useEffect, useRef } from "react";

const WAVEFORM_COLOR = "#cbd5e1"; // slate-300
const BASELINE_COLOR = "#e2e8f0"; // slate-200

/**
 * Draws an audio file's waveform from its peaks (see audioPeaks), mirrored
 * around a center line. Without peaks (still decoding, or the browser can't
 * decode the format) it draws just the center line.
 *
 * markerRef is attached to the playhead marker, which the caller positions
 * directly (style.left as a percentage) every animation frame.
 */
const Waveform = ({ peaks, width, height, markerRef }) => {
  const canvasRef = useRef();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const middle = height / 2;
    ctx.fillStyle = BASELINE_COLOR;
    ctx.fillRect(0, middle - 0.5, width, 1);
    if (!peaks) return;

    // One bar per CSS pixel, using the loudest peak that falls within it.
    ctx.fillStyle = WAVEFORM_COLOR;
    const perPixel = peaks.length / width;
    for (let x = 0; x < width; x++) {
      const start = Math.floor(x * perPixel);
      const end = Math.max(start + 1, Math.floor((x + 1) * perPixel));
      let peak = 0;
      for (let i = start; i < end && i < peaks.length; i++) {
        if (peaks[i] > peak) peak = peaks[i];
      }
      const half = Math.max(0.5, peak * middle);
      ctx.fillRect(x, middle - half, 1, 2 * half);
    }
  }, [peaks, width, height]);

  return (
    <div className="relative" style={{ width, height }}>
      <canvas
        ref={canvasRef}
        className="block"
        style={{ width, height }}
        aria-hidden="true"
      />
      <div
        ref={markerRef}
        className="absolute top-0 h-full w-0.5 bg-slate-600 opacity-0"
      />
    </div>
  );
};

export default Waveform;
