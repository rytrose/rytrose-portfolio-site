import { Canvas } from "@react-three/fiber";

const Box = () => {
  return (
    <mesh>
      <boxGeometry args={[2, 2, 2]} />
      <meshBasicMaterial />
    </mesh>
  );
};

const GraffitiCanvas3d = () => {
  return (
    // Fills the viewport between the fixed Nav and Footer, escaping Layout's padding:
    // - fixed left-0 right-0: pinned to the viewport, full width
    // - top-[49px]: starts below the Nav (49px tall)
    // - bottom-0: on mobile the Footer is hidden, so extend to the bottom edge
    // - sm:bottom-[49px]: from sm up, stop above the Footer (49px tall)
    // Update the 49px values if the Nav or Footer height changes.
    // R3F's Canvas fills this container and resizes with it automatically.
    <div className="fixed left-0 right-0 top-[49px] bottom-0 sm:bottom-[49px]">
      <Canvas
        camera={{ fov: 35, near: 0.1, far: 100, position: [0, 0, 10] }}
        dpr={[1, 2]}
      >
        <color attach="background" args={["skyblue"]} />
        <Box />
      </Canvas>
    </div>
  );
};

export default GraffitiCanvas3d;
