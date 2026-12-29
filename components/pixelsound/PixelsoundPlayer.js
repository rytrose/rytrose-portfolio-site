import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import Button from "../Button";
import Loading from "../Loading";
import Modal from "../Modal";
import Waveform from "./Waveform";
import useEventListener from "../../hooks/useEventListener";
import usePixelsound from "../../hooks/usePixelsound";
import useResizeObserver from "../../hooks/useResizeObserver";
import {
  TRAVERSAL,
  audioPeaks,
  defaultImage,
  prepareImage,
} from "../../utils/pixelsound";

// How the visitor plays the image. Modes other than HOVER are traversals,
// so their values are passed straight to pixelsound.traverseFrom.
const PLAY_MODE = Object.freeze({
  HOVER: "hover",
  RANDOM: TRAVERSAL.RANDOM,
  SCAN: TRAVERSAL.SCAN,
});

// How each pixel is sonified.
const SOUND = Object.freeze({
  SINE: "sine",
  AUDIO: "audio",
});

const PLAY_MODE_OPTIONS = [
  {
    id: PLAY_MODE.HOVER,
    label: "hover",
    hint: "Move over the image to play it.",
  },
  {
    id: PLAY_MODE.RANDOM,
    label: "random",
    hint: "Click a pixel to start traversing the image at random.",
  },
  {
    id: PLAY_MODE.SCAN,
    label: "scan",
    hint: "Click a pixel to read the image from there, left to right.",
  },
];

const SOUND_HINTS = {
  [SOUND.SINE]: "Red sets the pitch of a sine wave; green, how long it lasts.",
  [SOUND.AUDIO]:
    "Red picks a spot in your audio file, green how much of it plays, and blue how fast.",
};

// Height of the audio file's waveform, shown below the canvas, in CSS pixels.
const WAVEFORM_HEIGHT = 40;
// On very short windows, the canvas stays at least this tall and the page
// scrolls instead.
const MIN_HEIGHT = 200;
// Smallest highlight drawn around the playing pixel, in CSS pixels.
const MIN_HIGHLIGHT = 10;
// Longest a file picker spinner shows if the picker never reports opening.
const PICKER_TIMEOUT_MS = 10000;

// Controls that open a file picker; a spinner shows next to the one opening.
const PICKER_TRIGGER = Object.freeze({
  IMAGE: "image",
  AUDIO_OPTION: "audioOption",
  CHANGE_AUDIO: "changeAudio",
});

const fractionalPoint = (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  return [
    (e.clientX - rect.left) / rect.width,
    (e.clientY - rect.top) / rect.height,
  ];
};

// Volume slider is linear in loudness; pixelsound takes a power of 2 of gain.
const sliderToVolume = (v) => 2 * Math.log2(v);

const Option = ({ active, disabled, onClick, children }) => (
  <Button
    onClick={onClick}
    disabled={disabled}
    underline={active}
    className={`text-sm ${active ? "!text-slate-700" : ""}`}
  >
    {children}
  </Button>
);

const PixelsoundPlayer = () => {
  const { pixelsound: ps, error: loadError } = usePixelsound();
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [imageName, setImageName] = useState(null);
  const [imageSize, setImageSize] = useState({ width: 48, height: 32 });
  const [audioFile, setAudioFile] = useState(null);
  const [audioPeaksData, setAudioPeaksData] = useState(null);
  const [sound, setSound] = useState(SOUND.SINE);
  const [playMode, setPlayMode] = useState(PLAY_MODE.HOVER);
  const [volume, setVolume] = useState(0.8);
  const [showIntro, setShowIntro] = useState(true);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showInfoPulse, setShowInfoPulse] = useState(false);
  const [maxHeight, setMaxHeight] = useState(0);
  const [openingPicker, setOpeningPicker] = useState(null); // A PICKER_TRIGGER

  const containerRef = useRef();
  const canvasRef = useRef();
  const scrubRef = useRef();
  const imageInputRef = useRef();
  const audioInputRef = useRef();
  const bitmapRef = useRef(null);
  const defaultImageRef = useRef(null);
  const audioBytesRef = useRef(null);
  const audioLoadRef = useRef(0); // Which audio file is current, for its waveform

  const { width: containerWidth } = useResizeObserver({ ref: containerRef });

  // The canvas may fill the window from where it starts down to the footer.
  // Measured after every render, since the controls above it can change
  // height (wrapping, messages); only a changed value re-renders.
  const measureMaxHeight = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    // Page content below the canvas (padding), which doesn't change with the
    // canvas's own height, so this settles after one pass.
    const below = document.body.getBoundingClientRect().bottom - rect.bottom;
    // The site footer is fixed to the bottom of the window on wider screens.
    const footer = document.querySelector("footer");
    const footerHeight =
      footer && getComputedStyle(footer).position === "fixed"
        ? footer.getBoundingClientRect().height
        : 0;
    const height = Math.max(
      MIN_HEIGHT,
      Math.floor(
        window.innerHeight -
          (rect.top + window.scrollY) -
          Math.max(0, below) -
          footerHeight,
      ),
    );
    setMaxHeight((prev) => (prev === height ? prev : height));
  }, []);
  useLayoutEffect(measureMaxHeight);
  useEventListener(
    "resize",
    measureMaxHeight,
    typeof window === "undefined" ? undefined : window,
  );

  // Fit the image to the container's width, capped by the space available.
  const [displayWidth, displayHeight] = (() => {
    if (containerWidth <= 0 || maxHeight <= 0) return [0, 0];
    const aspect = imageSize.height / imageSize.width;
    let w = containerWidth;
    let h = w * aspect;
    if (h > maxHeight) {
      h = maxHeight;
      w = h / aspect;
    }
    return [Math.floor(w), Math.floor(h)];
  })();

  // Show the default image right away; it's handed to pixelsound on start.
  useEffect(() => {
    defaultImageRef.current = defaultImage();
    defaultImageRef.current.then(({ bitmap }) => {
      if (bitmapRef.current) return;
      bitmapRef.current = bitmap;
      setImageSize({ width: bitmap.width, height: bitmap.height });
    });
  }, []);

  // Ping the info button to draw attention, as on /graffiti: start a little
  // after page load, and stop after a while if it hasn't been clicked.
  useEffect(() => {
    const start = setTimeout(() => setShowInfoPulse(true), 3000);
    const stop = setTimeout(() => setShowInfoPulse(false), 30000);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, []);

  // Stop playing when leaving the page; the Go runtime itself stays loaded.
  useEffect(
    () => () => {
      try {
        globalThis.pixelsound?.stop();
      } catch {
        // Audio was never started.
      }
    },
    [],
  );

  // Runs fn, showing a spinner while it's pending and its error if it fails.
  const run = useCallback(async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, []);

  // Must run from a click: browsers only start audio after a user gesture.
  const start = () =>
    run(async () => {
      await ps.init();
      const { bytes } = await defaultImageRef.current;
      await ps.setImage(bytes);
      ps.useSineColor();
      ps.setVolume(sliderToVolume(volume));
      setStarted(true);
      setShowIntro(false);
    });

  const chooseImage = (file) =>
    run(async () => {
      const { bitmap, bytes } = await prepareImage(file);
      await ps.setImage(bytes);
      bitmapRef.current = bitmap;
      setImageSize({ width: bitmap.width, height: bitmap.height });
      setImageName(file.name);
    });

  const chooseAudio = (file) =>
    run(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { duration } = await ps.setAudio(bytes);
      // Only now is this the current file: if loading failed, the previous
      // file (and its waveform) is still the one playing.
      const load = ++audioLoadRef.current;
      audioBytesRef.current = bytes;
      setAudioFile({ name: file.name, duration });
      setSound(SOUND.AUDIO);
      // Draw the waveform when it's ready, without holding up playback. If
      // the browser can't decode the format, the waveform stays a plain line.
      setAudioPeaksData(null);
      audioPeaks(bytes).then(
        (peaks) => load === audioLoadRef.current && setAudioPeaksData(peaks),
        () => {},
      );
    });

  const chooseSound = (next) =>
    run(async () => {
      if (next === SOUND.SINE) ps.useSineColor();
      else await ps.setAudio(audioBytesRef.current);
      setSound(next);
    });

  // Opens a file input's picker, showing a spinner next to the control that
  // opened it (a PICKER_TRIGGER) until the picker appears: some systems take
  // a moment to open it. Browsers have no "picker opened" event, but the
  // window loses focus when it opens. Choosing a file or cancelling also ends
  // the wait, with a timeout in case none of those fire.
  const openPicker = (input, trigger) => {
    setOpeningPicker(trigger);
    let timer;
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("blur", done);
      input.removeEventListener("change", done);
      input.removeEventListener("cancel", done);
      setOpeningPicker(null);
    };
    timer = setTimeout(done, PICKER_TIMEOUT_MS);
    window.addEventListener("blur", done);
    input.addEventListener("change", done);
    input.addEventListener("cancel", done);
    input.click();
  };

  const chooseVolume = (v) => {
    setVolume(v);
    if (!started) return;
    ps.setMuted(v === 0);
    if (v > 0) ps.setVolume(sliderToVolume(v));
  };

  const play = (fn) => {
    try {
      fn();
    } catch (err) {
      setError(err.message);
    }
  };

  const onPointerMove = (e) => {
    if (!started || playMode !== PLAY_MODE.HOVER) return;
    const [x, y] = fractionalPoint(e);
    play(() => ps.playAt(x, y));
  };

  const onPointerDown = (e) => {
    if (!started) return;
    const [x, y] = fractionalPoint(e);
    play(() =>
      playMode === PLAY_MODE.HOVER
        ? // A click or tap replays the pixel, even the one already playing.
          ps.playAt(x, y, true)
        : ps.traverseFrom(x, y, playMode),
    );
  };

  const onPointerLeave = () => {
    if (started && playMode === PLAY_MODE.HOVER) ps.stop();
  };

  const choosePlayMode = (mode) => {
    if (started) ps.stop();
    setPlayMode(mode);
  };

  // Draw the image, the playing pixel and the audio position every frame.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || displayWidth <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(displayWidth * dpr);
    canvas.height = Math.round(displayHeight * dpr);
    const ctx = canvas.getContext("2d");

    let frame;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, displayWidth, displayHeight);
      const bitmap = bitmapRef.current;
      if (bitmap) {
        // Keep small images crisp, so each pixel reads as a pixel.
        ctx.imageSmoothingEnabled = bitmap.width >= displayWidth;
        ctx.drawImage(bitmap, 0, 0, displayWidth, displayHeight);
      }
      if (started && ps) {
        const { point, scrub } = ps.getState();
        if (point && bitmap) {
          const size = Math.max(MIN_HIGHLIGHT, displayWidth / bitmap.width);
          const x = point.fx * displayWidth - size / 2;
          const y = point.fy * displayHeight - size / 2;
          ctx.fillStyle = `rgb(${point.color.join(",")})`;
          ctx.fillRect(x, y, size, size);
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#fff";
          ctx.strokeRect(x - 1, y - 1, size + 2, size + 2);
          ctx.lineWidth = 1;
          ctx.strokeStyle = "#000";
          ctx.strokeRect(x - 2.5, y - 2.5, size + 5, size + 5);
        }
        if (scrubRef.current) {
          scrubRef.current.style.left = `${(scrub ?? 0) * 100}%`;
          scrubRef.current.style.opacity = scrub === null ? 0 : 1;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [displayWidth, displayHeight, started, ps]);

  const message = loadError
    ? `pixelsound failed to load: ${loadError.message}`
    : error;
  const hint = PLAY_MODE_OPTIONS.find((m) => m.id === playMode).hint;

  return (
    <div className="flex flex-col items-center gap-6 pb-8">
      <div className="flex w-full justify-between items-center">
        <div className="w-[42px]"></div>
        <h1 className="font-serif text-2xl text-center">pixelsound</h1>
        <div className="relative">
          {showInfoPulse && (
            <span className="absolute inset-0 rounded-full animate-ping-slow bg-slate-200 pointer-events-none" />
          )}
          <Button
            border
            className={"w-[42px] block rounded-full"}
            onClick={() => {
              setShowInfoModal(true);
              setShowInfoPulse(false);
            }}
          >
            ?
          </Button>
        </div>
      </div>

      {showIntro && (
        <Modal
          open={showIntro}
          onClose={() => setShowIntro(false)}
          showClose={false}
        >
          <div className="flex flex-col justify-center">
            <p className="text-md">Would you like to make art?</p>
            {message && (
              <p className="mt-2 text-sm text-red-700 text-center">{message}</p>
            )}
            <div className="flex justify-center mt-2">
              {loadError ? null : ps && !busy ? (
                <Button onClick={start} className="font-serif text-center">
                  yes
                </Button>
              ) : (
                <Loading className="w-[24px]" fill="#94a3b8" />
              )}
            </div>
          </div>
        </Modal>
      )}

      {showInfoModal && (
        <Modal open={showInfoModal} onClose={() => setShowInfoModal(false)}>
          <div className="font-serif text-lg mb-4">what is this?</div>
          <div className="text-sm">
            Every pixel makes a sound. Play an image by moving across it, or let
            it play itself. Use today&apos;s color palette, or bring your own
            image and audio file. Built in Go, compiled to WebAssembly.
          </div>
        </Modal>
      )}

      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Button
            border
            disabled={!started || busy || !!openingPicker}
            onClick={() =>
              openPicker(imageInputRef.current, PICKER_TRIGGER.IMAGE)
            }
            className="text-sm"
          >
            {imageName ? "change image" : "choose image"}
          </Button>
          {((busy && started) || openingPicker === PICKER_TRIGGER.IMAGE) && (
            <Loading className="w-6 h-6" />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <span className="font-serif text-lg text-slate-500">play</span>
          {PLAY_MODE_OPTIONS.map(({ id, label }) => (
            <Option
              key={id}
              active={playMode === id}
              disabled={!started}
              onClick={() => choosePlayMode(id)}
            >
              {label}
            </Option>
          ))}
          <Option disabled={!started} onClick={() => ps.stop()}>
            stop
          </Option>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <span className="font-serif text-lg text-slate-500">sound</span>
          <Option
            active={sound === SOUND.SINE}
            disabled={!started || busy}
            onClick={() => chooseSound(SOUND.SINE)}
          >
            sine
          </Option>
          <Option
            active={sound === SOUND.AUDIO}
            disabled={!started || busy || !!openingPicker}
            onClick={() =>
              // The first time, pick a file; choosing one switches to it.
              audioFile
                ? chooseSound(SOUND.AUDIO)
                : openPicker(audioInputRef.current, PICKER_TRIGGER.AUDIO_OPTION)
            }
          >
            audio file
          </Option>
          {openingPicker === PICKER_TRIGGER.AUDIO_OPTION && (
            <Loading className="w-5 h-5" />
          )}
          {sound === SOUND.AUDIO && audioFile && (
            <>
              <span className="text-xs text-slate-500">
                {audioFile.name} ({audioFile.duration.toFixed(1)}s)
              </span>
              <Button
                border
                disabled={busy || !!openingPicker}
                onClick={() =>
                  openPicker(audioInputRef.current, PICKER_TRIGGER.CHANGE_AUDIO)
                }
                className="text-sm"
              >
                change audio
              </Button>
              {openingPicker === PICKER_TRIGGER.CHANGE_AUDIO && (
                <Loading className="w-5 h-5" />
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 w-64">
          <span className="font-serif text-lg text-slate-500">volume</span>
          <Slider
            className="flex items-center flex-1 cursor-pointer"
            value={volume}
            step={0.01}
            maxValue={1}
            onChange={chooseVolume}
            aria-label="Volume"
          >
            <SliderTrack className="relative flex items-center mx-3 w-full h-5">
              <div className="h-px w-full bg-slate-200 pointer-events-none" />
              <SliderThumb className="absolute w-4 h-4 rounded-full border border-slate-300 active:border-slate-400 bg-white outline-none -translate-y-1/2 top-1/2" />
            </SliderTrack>
          </Slider>
        </div>

        <p className="text-xs text-slate-500 max-w-md">
          {hint} {SOUND_HINTS[sound]}
        </p>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (file) chooseImage(file);
          }}
        />
        <input
          ref={audioInputRef}
          type="file"
          accept=".mp3,.wav,.ogg,.flac,audio/mpeg,audio/wav,audio/ogg,audio/flac"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = "";
            if (file) chooseAudio(file);
          }}
        />
      </div>

      {message && <p className="text-sm text-red-700 text-center">{message}</p>}

      {/* The waveform sits outside containerRef, so the height measurement
          counts it as space below the canvas. */}
      <div className="w-full flex flex-col items-center gap-2">
        <div ref={containerRef} className="w-full flex justify-center">
          <div
            className="relative"
            style={{ width: displayWidth, height: displayHeight }}
          >
            <canvas
              ref={canvasRef}
              className={`block touch-none ${started ? "cursor-crosshair" : ""}`}
              style={{ width: displayWidth, height: displayHeight }}
              onPointerMove={onPointerMove}
              onPointerDown={onPointerDown}
              onPointerLeave={onPointerLeave}
              aria-label="Image to play"
              role="img"
            />
            {/* If the intro is dismissed (Escape) before starting, offer a
              way to start from the canvas. */}
            {!started && !showIntro && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/60">
                {loadError ? null : ps && !busy ? (
                  <Button
                    border
                    onClick={start}
                    className="bg-white font-serif text-lg !text-slate-700 hover:!text-slate-900 !border-slate-400 hover:!border-slate-600"
                  >
                    start
                  </Button>
                ) : (
                  <Loading className="w-12 h-12" />
                )}
              </div>
            )}
          </div>
        </div>
        {sound === SOUND.AUDIO && (
          <Waveform
            peaks={audioPeaksData}
            width={displayWidth}
            height={WAVEFORM_HEIGHT}
            markerRef={scrubRef}
          />
        )}
      </div>
    </div>
  );
};

export default PixelsoundPlayer;
