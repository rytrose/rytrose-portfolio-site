import { useEffect, useState } from "react";
import { loadPixelsound } from "../utils/pixelsound";

/**
 * Loads pixelsound's WebAssembly build in the browser.
 * Returns { pixelsound, error }: pixelsound is its API once loaded.
 */
const usePixelsound = () => {
  const [pixelsound, setPixelsound] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    loadPixelsound().then(
      (ps) => !cancelled && setPixelsound(ps),
      (err) => !cancelled && setError(err),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return { pixelsound, error };
};

export default usePixelsound;
