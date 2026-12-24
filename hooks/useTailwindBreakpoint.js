import { useEffect, useState } from "react";
import resolveConfig from "tailwindcss/resolveConfig";
import tailwindConfig from "../tailwind.config";

const resolvedTailwindConfig = resolveConfig(tailwindConfig);

const useTailwindBreakpoint = (breakpoint) => {
  const [innerWidth, setInnerWidth] = useState(0);

  useEffect(() => {
    const onResize = () => setInnerWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    // Call explicitly for page load
    onResize();
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Derived during render; innerWidth is 0 until the client measures it
  const value = resolvedTailwindConfig.theme.screens[breakpoint];
  if (!value) return false;
  const px = +value.slice(0, value.indexOf("px"));
  return innerWidth >= px;
};

export default useTailwindBreakpoint;
