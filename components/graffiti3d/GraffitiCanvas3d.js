import { OrbitControls, useTexture } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { MathUtils, RepeatWrapping } from "three";

const brickTextureDir = "/textures/narrowbricks";

const Box = ({
  size = 2,
  color = "purple",
  transparent = true,
  opacity = 0.5,
  children,
  ...props
}) => {
  const meshRef = useRef();
  const matRef = useRef();
  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    meshRef.current.rotation.y += MathUtils.degToRad(10) * delta;
  });
  const textureMaps = useTexture(
    {
      map: `${brickTextureDir}/albedo.webp`,
      aoMap: `${brickTextureDir}/ao.webp`,
      normalMap: `${brickTextureDir}/normal-dx.webp`,
      roughnessMap: `${brickTextureDir}/roughness.webp`,
    },
    (textures) => {
      textures.map((t) => {
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.set(2, 2);
      });
    },
  );

  return (
    <mesh ref={meshRef} {...props}>
      <boxGeometry args={[size, size, size]} />
      <meshStandardMaterial
        ref={matRef}
        {...textureMaps}
        normalScale={[1, -1]}
      />
      {children}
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
        <OrbitControls makeDefault />
        <color attach="background" args={["skyblue"]} />
        <directionalLight
          color={"white"}
          intensity={4}
          position={[10, 10, 10]}
        />
        <hemisphereLight
          color={"white"}
          groundColor={"darkgray"}
          intensity={1}
          position={[1, 0, 0]}
        />
        <Box
          position={[0, 0, 0]}
          rotation={[Math.PI / 4, Math.PI / 4, Math.PI / 4]}
        />
        <Box
          color="green"
          scale={2}
          position={[3, 1, -5]}
          rotation={[0.0, 0.0, Math.PI / 4]}
        >
          <Box
            scale={0.5}
            position={[0, 0, 1.4]}
            rotation={[Math.PI / 4, Math.PI / 4, 0]}
            color="red"
          />
        </Box>
      </Canvas>
    </div>
  );
};

export default GraffitiCanvas3d;
