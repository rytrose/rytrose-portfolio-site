import { Circle } from "fabric";
import {
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import { compressToUTF16, decompressFromUTF16 } from "lz-string";
import Modal from "../Modal";
import useResizeObserver from "../../hooks/useResizeObserver";
import useFabric from "../../hooks/useFabric";
import useKeyPress from "../../hooks/useKeyPress";
import useVisitor from "../../hooks/useVisitor";
import GraffitiBrush from "../../utils/fabric/models/GraffitiBrush";
import Button from "../Button";
import ProgressBar from "../ProgressBar";
import useGraffitiSound from "../../hooks/useGraffitiSound";
import Loading from "../Loading";
import { colorsForDate } from "../../utils/color";
import useGraffitiPalette from "./GraffitiPalette";
import useTailwindBreakpoint from "../../hooks/useTailwindBreakpoint";

const MAX_PAINT = 120000;
const TOTAL_REFILL_TIME_MS =
  process.env.NEXT_PUBLIC_DEV === "true"
    ? 30 * 1000 // 10 seconds
    : 10 * 60 * 1000; // 10 minutes
const REFILL_INTERVAL_MS = 1000 / 60;

// Browser-only values read with useSyncExternalStore so the server render
// (and hydration) uses the fallback, then the client re-renders with the real
// value. Neither value changes while the page is open, so subscribe is a no-op.
const subscribeNoop = () => () => {};
const getIsMac = () => window.navigator.platform.indexOf("Mac") === 0;
const getIsMacServer = () => false;
// Cached so the snapshot is referentially stable across renders. Computed once
// per page load, from the visitor's local date.
let clientColorPalette;
const getColorPalette = () =>
  (clientColorPalette ??= colorsForDate(new Date()));
const EMPTY_PALETTE = [];
const getColorPaletteServer = () => EMPTY_PALETTE;

const GraffitiCanvas = () => {
  // Modal state
  const [showModal, setShowModal] = useState(true);
  const [soundLoading, setSoundLoading] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showInfoPulse, setShowInfoPulse] = useState(false);

  // Sound reference
  const [soundRef, startSound] = useGraffitiSound();

  // Visitor state
  const [visitor, visitorRef, visitorDispatch] = useVisitor();

  // Graffiti groups added to the canvas that haven't yet been committed
  const stagedGroupsRef = useRef([]);
  const [changesStaged, setChangesStaged] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Colors for the day
  const colorPalette = useSyncExternalStore(
    subscribeNoop,
    getColorPalette,
    getColorPaletteServer,
  );

  // Paint bar color: the selected color, or the palette's first color until
  // one is picked
  const [selectedColor, setSelectedColor] = useState(null);
  const paintColor = selectedColor ?? colorPalette[0] ?? "#000000";

  // Brush size
  const [brushSize, setBrushSize] = useState(0.5);

  // Tailwind breakpoint
  const tailWindSm = useTailwindBreakpoint("sm");

  // Platform detection for keyboard differences
  const isMac = useSyncExternalStore(subscribeNoop, getIsMac, getIsMacServer);

  // Ping the info button to draw attention
  useEffect(() => {
    // Start the animation a little after page load
    setTimeout(() => setShowInfoPulse(true), 3000);
    // Stop the animation after a while if the info button hasn't been clicked
    const t = setTimeout(() => setShowInfoPulse(false), 30000);
    return () => clearTimeout(t);
  }, []);

  // Update visitor paint to max paint if unset
  useEffect(() => {
    let paint = visitor?.paint;
    if (paint === -1) {
      paint = MAX_PAINT;
      visitorDispatch({ type: "setPaint", paint: MAX_PAINT });
    }
  }, [visitor.paint, visitorDispatch]);

  // Ref for the div containing the canvas
  const divRef = useRef();
  // Options for the fabric canvas. Must be memoized otherwise
  // the callback ref will change on every render and the canvas
  // will be continuously disposed and recreated.
  const fabricOptions = useMemo(
    () => ({
      isDrawingMode: true,
      freeDrawingCursor: "none",
    }),
    [],
  );
  const [canvasElRef, fabricCanvasRef] = useFabric(fabricOptions);

  // Used to indicate when the canvas was loaded from JSON to prevent
  // group added events before the first canvas load
  const loadedCanvasRef = useRef(false);

  // Resizes the canvas responsively
  const onDivResize = useCallback(
    (size) => {
      if (!size) return;
      if (!fabricCanvasRef.current) return;
      const canvas = fabricCanvasRef.current;

      const ratio = canvas.getWidth() / canvas.getHeight();
      const containerWidth = size.width;
      const containerHeight = size.height;
      const maxWidthHeight = containerWidth / ratio;
      let scale, zoom, width, height;

      if (maxWidthHeight > containerHeight) {
        scale = containerHeight / canvas.getHeight();
        zoom = canvas.getZoom() * scale;
        width = containerHeight * ratio;
        height = containerHeight;
      } else {
        scale = containerWidth / canvas.getWidth();
        zoom = canvas.getZoom() * scale;
        width = containerWidth;
        height = containerWidth / ratio;
      }
      canvas.setDimensions({ width, height });
      canvas.setViewportTransform([zoom, 0, 0, zoom, 0, 0]);
    },
    [fabricCanvasRef],
  );

  // Calls the canvas resizing callback whenever the canvas div's size changes
  useResizeObserver({
    ref: divRef,
    onResize: onDivResize,
  });

  // Creates the brush cursor
  const cursorRef = useRef(
    new Circle({
      // Start cursor off-screen
      left: -100,
      top: -100,
      radius: 0,
      fill: undefined,
      stroke: "rgb(226,232,240)",
      strokeWidth: 4,
      originX: "center",
      originY: "center",
      excludeFromExport: true,
    }),
  );

  // Sets up the canvas event handlers
  useEffect(() => {
    // Setup sound
    const sound = soundRef.current;

    // Setup canvas
    const canvas = fabricCanvasRef.current;
    canvas.add(cursorRef.current);

    // Setup fabric event handlers
    canvas.on("mouse:up", (_) => {
      // For development use only
    });

    // Updates the brush cursor
    canvas.on("mouse:move", (event) => {
      const cursor = cursorRef.current;
      const { x, y } = canvas.getScenePoint(event.e);
      cursor
        .set({
          left: x,
          top: y,
        })
        .setCoords();
      canvas.bringObjectToFront(cursor);
      canvas.requestRenderAll();
    });

    // Hides the brush cursor
    canvas.on("mouse:out", (_) => {
      const cursor = cursorRef.current;
      cursor
        .set({
          left: -100,
          top: -100,
        })
        .setCoords();
      canvas.requestRenderAll();
    });

    // When graffiti groups are changed, updates the audio pipeline
    const updateAudioForGroups = (eventType) => {
      return (e) => {
        if (e.target.type === "graffitigroup") {
          const groups = canvas.getObjects("graffitiGroup");
          // Update the current sound
          sound.updateGroups(eventType, e.target, groups);
        }
      };
    };
    canvas.on("object:added", updateAudioForGroups("added"));
    canvas.on("object:removed", updateAudioForGroups("removed"));

    // Add new group to staged groups
    canvas.on("object:added", (e) => {
      if (loadedCanvasRef.current && e.target.type === "graffitigroup") {
        stagedGroupsRef.current.push(e.target);
        setChangesStaged(true);
      }
    });

    // Remove group from staged groups
    canvas.on("object:removed", (e) => {
      const stagedGroups = stagedGroupsRef.current;
      if (e.target.type === "graffitigroup") {
        const i = stagedGroups.indexOf(e.target);
        if (i >= 0) {
          stagedGroups.splice(i, 1);
        }
        if (stagedGroups.length === 0) {
          setChangesStaged(false);
        }
      }
    });

    // Initializes canvas from state
    (async () => {
      try {
        const res = await fetch("/api/graffiti");
        const data = await res.text();
        console.log("canvas size in bytes", data.length * 2);
        if (data) {
          const serializedCanvas = decompressFromUTF16(data);
          await canvas.loadFromJSON(serializedCanvas);
          canvas.requestRenderAll();
        }
      } finally {
        loadedCanvasRef.current = true;
      }
    })();
  }, [
    fabricCanvasRef,
    soundRef,
    cursorRef,
    visitorRef,
    visitorDispatch,
    stagedGroupsRef,
    loadedCanvasRef,
  ]);

  // Dispatches an update to visitor.paint. This callback will be
  // called from the fabric objects.
  const updatePaint = useCallback(
    (paint) => {
      visitorDispatch({ type: "setPaint", paint: paint });
    },
    [visitorDispatch],
  );

  // Stores the last time paint was used to determine the current
  // value for paint after refilling over time
  const setLastPainted = useCallback(() => {
    visitorDispatch({
      type: "setLastPainted",
      lastPainted: {
        t: new Date().getTime(),
        paint: visitorRef.current.paint,
      },
    });
  }, [visitorRef, visitorDispatch]);

  // Sets up the graffiti brush
  useEffect(() => {
    if (typeof visitor.id === "undefined") return;
    const canvas = fabricCanvasRef.current;
    const brush = new GraffitiBrush(canvas, visitorRef, cursorRef, updatePaint);
    const newSize = brush.setBrushSize(0.5);
    cursorRef.current.set({ radius: newSize });
    brush.color = colorPalette[0];
    canvas.freeDrawingBrush = brush;
  }, [
    fabricCanvasRef,
    visitorRef,
    cursorRef,
    visitor.id,
    updatePaint,
    colorPalette,
  ]);

  // Resizes the brush, expects a value between 0-1
  const onBrushResize = useCallback(
    (value) => {
      const canvas = fabricCanvasRef.current;
      const brush = canvas.freeDrawingBrush;
      const newSize = brush.setBrushSize(value);
      if (cursorRef.current.get("radius") !== newSize) {
        cursorRef.current.set({ radius: newSize });
        setBrushSize(value);
      }
    },
    [fabricCanvasRef, cursorRef],
  );

  // Updates the brush color
  const setBrushColor = useCallback(
    (color) => {
      const canvas = fabricCanvasRef.current;
      if (!canvas) return;
      const brush = canvas.freeDrawingBrush;
      brush.color = color;
      setSelectedColor(color);
    },
    [fabricCanvasRef],
  );

  // Graffiti palette component
  const [GraffitiPalette, incrementGraffitiPalette, decrementGraffitiPalette] =
    useGraffitiPalette(colorPalette, setBrushColor);

  // Sets up changing color key shortcuts
  useKeyPress("KeyW", decrementGraffitiPalette);
  useKeyPress("KeyE", incrementGraffitiPalette);

  // Sets up paint refill
  useEffect(() => {
    const interval = setInterval(() => {
      // Don't fill up the paint while actively painting
      const canvas = fabricCanvasRef.current;
      if (canvas.freeDrawingBrush.painting) return;

      // Don't fill up paint if there are staged groups
      const stagedGroups = stagedGroupsRef.current;
      if (stagedGroups.length > 0) return;

      // Ensure visitor state is loaded before trying to fill paint
      const paint = visitorRef.current?.paint;
      if (typeof paint === "undefined") return;

      // Don't fill past max paint
      if (paint === MAX_PAINT) return;

      // If no last painted, there is not any paint to fill
      const lastPainted = visitorRef.current?.lastPainted;
      if (typeof lastPainted === "undefined") return;

      // Compute the new paint value given a rate of fill
      // and the time since we started filling (after the last paint)
      const newPaint = Math.min(
        lastPainted.paint +
          (MAX_PAINT / TOTAL_REFILL_TIME_MS) * (Date.now() - lastPainted.t),
        MAX_PAINT,
      );
      updatePaint(newPaint);
    }, REFILL_INTERVAL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [fabricCanvasRef, visitorRef, stagedGroupsRef, updatePaint]);

  // Sets up undo/redo
  const stackRef = useRef([]);
  const undo = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const stack = stackRef.current;
    const visitor = visitorRef.current;
    const stagedGroups = stagedGroupsRef.current;
    const groups = canvas.getObjects("graffitiGroup");
    if (groups.length === 0) return;
    const last = groups.pop();
    if (!stagedGroups.includes(last)) {
      groups.push(last);
      return;
    }
    stack.push(last);
    canvas.remove(last);
    updatePaint(Math.min(MAX_PAINT, visitor.paint + last.computePaint()));
    setCanRedo(true);
  }, [fabricCanvasRef, visitorRef, stackRef, stagedGroupsRef, updatePaint]);

  const redo = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const stack = stackRef.current;
    const visitor = visitorRef.current;
    if (stack.length === 0) return;
    const last = stack.pop();
    if (visitor.paint < last.computePaint()) {
      stack.push(last);
      return;
    }
    canvas.add(last);
    updatePaint(visitor.paint - last.computePaint());
    setCanRedo(stack.length > 0);
  }, [fabricCanvasRef, visitorRef, stackRef, updatePaint]);

  useKeyPress(
    useCallback(
      (e) => {
        return (
          e.code === "KeyZ" &&
          !e.shiftKey &&
          ((isMac && e.metaKey) || (!isMac && e.ctrlKey))
        );
      },
      [isMac],
    ),
    undo,
  );
  useKeyPress(
    useCallback(
      (e) => {
        return (
          e.code === "KeyZ" &&
          e.shiftKey &&
          ((isMac && e.metaKey) || (!isMac && e.ctrlKey))
        );
      },
      [isMac],
    ),
    redo,
  );

  // Sets up brush sizing keys, brush won't resize if painting
  useKeyPress(
    "KeyA",
    useCallback(() => {
      onBrushResize(Math.max(brushSize - 0.05, 0));
    }, [brushSize, onBrushResize]),
  );
  useKeyPress(
    "KeyD",
    useCallback(() => {
      onBrushResize(Math.min(brushSize + 0.05, 1));
    }, [brushSize, onBrushResize]),
  );

  // Saves the current changes to the canvas
  const commitChanges = useCallback(() => {
    // Update the timestamp of most recent change
    setLastPainted();

    // Clear the staged groups
    stagedGroupsRef.current = [];
    setChangesStaged(false);

    // Clear the undo/redo stack
    stackRef.current = [];

    // Serialize canvas
    const canvas = fabricCanvasRef.current;
    const serializedCanvas = compressToUTF16(JSON.stringify(canvas));
    (async () => {
      const res = await fetch("/api/graffiti", {
        method: "POST",
        body: serializedCanvas,
      });
    })();
  }, [stagedGroupsRef, stackRef, fabricCanvasRef, setLastPainted]);

  // -mt-8 and -mb-8 cancel Layout's py-8 padding so the height only needs to account for
  // Nav's mt-[49px] and mb-[49px] (98px total). Update if Nav or Footer height changes.
  return (
    <div className="flex flex-col -mt-8 -mb-8 h-[calc(100vh-98px)] pb-4">
      <div className="flex justify-between mt-4 mb-[-10px]">
        <div className={"w-[42px]"}></div>
        <Button
          className="font-serif rounded-xl"
          border
          onClick={commitChanges}
          disabled={!changesStaged}
        >
          submit
        </Button>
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
      <div className="flex mt-8 mb-2 justify-center items-center">
        {tailWindSm && (
          <div className="text-xs font-serif text-slate-400">&ndash; (W)</div>
        )}
        {GraffitiPalette}
        {tailWindSm && (
          <div className="text-xs font-serif text-slate-400">+ (E)</div>
        )}
      </div>
      <div className="flex mt-4 mb-2 justify-center items-center">
        {tailWindSm && (
          <div className="text-xs font-serif text-slate-400">&ndash; (A)</div>
        )}
        <Slider
          className="flex items-center w-[80%] xl:w-[50%] cursor-pointer"
          value={brushSize}
          step={0.01}
          maxValue={1}
          onChange={onBrushResize}
          aria-label="Brush size slider"
        >
          <SliderTrack className="relative flex items-center mx-3 w-full h-5">
            <div className="h-px w-full bg-slate-200 pointer-events-none" />
            <SliderThumb className="absolute w-4 h-4 rounded-full border border-slate-300 active:border-slate-400 bg-white outline-none -translate-y-1/2 top-1/2" />
          </SliderTrack>
        </Slider>
        {tailWindSm && (
          <div className="text-xs font-serif text-slate-400">+ (D)</div>
        )}
      </div>
      <div className="flex justify-center my-4">
        <div className="flex items-center w-[80%] xl:w-[50%]">
          <Button
            onClick={undo}
            disabled={!changesStaged}
            className="text-xs font-serif whitespace-nowrap"
          >
            ↺{tailWindSm && ` (${isMac ? "⌘" : "ctrl"}+Z)`}
          </Button>
          <ProgressBar
            className="h-4 flex-1 mx-2"
            progressColor={paintColor}
            progress={(visitor.paint / MAX_PAINT) * 100}
          />
          <Button
            onClick={redo}
            disabled={!canRedo}
            className="text-xs font-serif whitespace-nowrap"
          >
            ↻{tailWindSm && ` (${isMac ? "⌘⇧" : "ctrl+⇧"}+Z)`}
          </Button>
        </div>
      </div>
      <div
        ref={divRef}
        className="flex grow min-h-0 justify-center overflow-hidden"
      >
        <canvas
          className="border border-slate-200"
          ref={canvasElRef}
          width={2000}
          height={2000}
        />
      </div>
      {showModal && (
        <Modal
          open={showModal}
          onClose={() => setShowModal(false)}
          showClose={false}
        >
          <div className="flex flex-col justify-center">
            <p className="text-md">Would you like to create art?</p>
            <div className="flex justify-center mt-2">
              {soundLoading ? (
                <Loading className="w-[24px]" fill="#94a3b8" />
              ) : (
                <Button
                  onClick={async () => {
                    setSoundLoading(true);
                    await startSound();
                    setShowModal(false);
                    setSoundLoading(false);
                  }}
                  className="font-serif text-center"
                >
                  yes
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {showInfoModal && (
        <Modal open={showInfoModal} onClose={() => setShowInfoModal(false)}>
          <div className="font-serif text-lg mb-4">what is this?</div>
          <div className="text-sm mb-2">This is a community graffiti wall.</div>
          <div className="text-sm mb-2">
            Use your mouse or finger to pick a color and change the size of your
            spray. Take aim and add to the canvas, but beware — you only have a
            limited amount of paint. The wall is forgiving though, you can undo
            and redo your previous lines. When you&apos;re ready for the paint
            to dry, click &quot;submit&quot; to share your changes with the
            community. You&apos;ll get more paint in a little bit.
          </div>
          <div className="text-sm mb-4">
            Colors change daily. Paint refills completely every{" "}
            {TOTAL_REFILL_TIME_MS / 60000} minutes.
          </div>
          <div className="text-sm">Also, your paint makes sound.</div>
        </Modal>
      )}
    </div>
  );
};

export default GraffitiCanvas;
