import chroma from "chroma-js";
import Prando from "prando";
import { colorsForDate } from "./color";

// Traversal names accepted by pixelsound.traverseFrom (see pixelsound/README.md).
export const TRAVERSAL = Object.freeze({
  RANDOM: "random",
  SCAN: "scan",
});

// Built from the pixelsound submodule by scripts/build-pixelsound.sh.
const BASE = "/pixelsound";

// Longest side, in pixels, of images handed to pixelsound. Sonification is
// per pixel, so more detail mostly costs decode time and memory.
const MAX_IMAGE_SIZE = 1024;

let loading = null;

const loadScript = (src) =>
  new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });

const instantiate = async (go) => {
  const url = `${BASE}/pixelsound.wasm`;
  try {
    return await WebAssembly.instantiateStreaming(fetch(url), go.importObject);
  } catch (err) {
    // instantiateStreaming needs the application/wasm content type; fall back
    // to buffering the whole file if a server doesn't send it.
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`Failed to load ${url}: ${response.status}`);
    return WebAssembly.instantiate(
      await response.arrayBuffer(),
      go.importObject,
    );
  }
};

/**
 * Loads and starts the pixelsound WebAssembly program, resolving to its
 * JavaScript API (globalThis.pixelsound). The Go runtime can't be restarted,
 * so it is started at most once per page load and then reused, including
 * across client-side navigations.
 */
export const loadPixelsound = () => {
  if (globalThis.pixelsound) return Promise.resolve(globalThis.pixelsound);
  if (!loading) {
    loading = (async () => {
      if (!globalThis.Go) await loadScript(`${BASE}/wasm_exec.js`);
      const go = new globalThis.Go();
      const { instance } = await instantiate(go);
      // Not awaited: it settles only if the Go program exits.
      go.run(instance).catch((err) => console.error("pixelsound exited", err));
      if (!globalThis.pixelsound) throw new Error("pixelsound did not start");
      return globalThis.pixelsound;
    })();
    // Allow a retry after a failed load, e.g. a network error.
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
};

const canvasToBytes = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error("Unable to encode image"));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, "image/png"),
  );

/**
 * Prepares an image file for pixelsound: applies its EXIF orientation,
 * shrinks it to at most MAX_IMAGE_SIZE on its longest side, and re-encodes it
 * as PNG. Go then decodes exactly what the page displays.
 * Resolves to { bitmap, bytes } where bitmap is for drawing.
 */
export const prepareImage = async (file) => {
  const original = await createImageBitmap(file);
  const scale = Math.min(
    1,
    MAX_IMAGE_SIZE / Math.max(original.width, original.height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(original.width * scale));
  canvas.height = Math.max(1, Math.round(original.height * scale));
  canvas
    .getContext("2d")
    .drawImage(original, 0, 0, canvas.width, canvas.height);
  original.close();
  const bytes = await canvasToBytes(canvas);
  return { bitmap: await createImageBitmap(canvas), bytes };
};

/**
 * Draws a small mosaic in today's site palette (see utils/color.js), so there
 * is something to play before a visitor chooses an image.
 * Resolves to { bitmap, bytes }.
 */
export const defaultImage = async () => {
  const width = 48;
  const height = 32;
  const today = new Date();
  const scale = chroma.scale(colorsForDate(new Date(today))).mode("lab");
  today.setHours(0, 0, 0, 0);
  const rng = new Prando(`pixelsound-${today.toUTCString()}`);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t =
        0.6 * (x / width) + 0.4 * (y / height) + 0.25 * (rng.next() - 0.5);
      ctx.fillStyle = scale(Math.min(1, Math.max(0, t))).hex();
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const bytes = await canvasToBytes(canvas);
  return { bitmap: await createImageBitmap(canvas), bytes };
};

// Sample rate audio is decoded at for its waveform: low, to keep memory down
// (a 6 minute stereo file is about 23 MB at this rate), but plenty to show
// its loudness over time.
const WAVEFORM_SAMPLE_RATE = 8000;
// Number of peaks computed for a waveform; drawing scales them to fit.
const WAVEFORM_PEAKS = 2048;

/**
 * Computes an audio file's waveform, using the browser's own decoder (much
 * faster than decoding in WebAssembly). Resolves to a Float32Array of
 * WAVEFORM_PEAKS peak levels from 0 to 1, normalized so the loudest is 1.
 * Rejects if the browser can't decode the format.
 */
export const audioPeaks = async (bytes) => {
  // decodeAudioData takes ownership of its buffer, so decode a copy.
  const context = new OfflineAudioContext(1, 1, WAVEFORM_SAMPLE_RATE);
  const audio = await context.decodeAudioData(bytes.slice().buffer);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) =>
    audio.getChannelData(c),
  );
  const length = audio.length;
  const peaks = new Float32Array(WAVEFORM_PEAKS);
  let loudest = 0;
  for (let i = 0; i < WAVEFORM_PEAKS; i++) {
    const start = Math.floor((i * length) / WAVEFORM_PEAKS);
    const end = Math.max(
      start + 1,
      Math.floor(((i + 1) * length) / WAVEFORM_PEAKS),
    );
    let peak = 0;
    for (const data of channels) {
      for (let j = start; j < end && j < length; j++) {
        const level = Math.abs(data[j]);
        if (level > peak) peak = level;
      }
    }
    peaks[i] = peak;
    if (peak > loudest) loudest = peak;
  }
  if (loudest > 0) {
    for (let i = 0; i < WAVEFORM_PEAKS; i++) peaks[i] /= loudest;
  }
  return peaks;
};
