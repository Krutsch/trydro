# Trydro

Trydro is a small, declarative [Three.js](https://threejs.org/) scene renderer built on [Hydro's renderer API](https://github.com/Krutsch/hydro-js). Its core creates real Three.js objects, not DOM elements; bring your own scene, camera, renderer, and render loop, or opt into the browser canvas helper for resize, frames, and pointer raycasting.

## Install

Trydro is ESM-only and includes TypeScript declarations. Its peers are `hydro-js` 2.3.4 or later in the 2.3 line and `three` r187. Use the same copies of these peers in Trydro and in your app.

To try a local checkout with Node.js 22 or newer, run `npm ci && npm pack` in the Trydro directory, then install the generated `trydro-*.tgz` from your app. For a registry release, use `npm install trydro hydro-js@~2.3.4 three@~0.187.0`.

## Interactive demo: Perihelion

[Try Perihelion on CodePen](https://codepen.io/editor/FabianK/pen/01a25f53-7723-7f84-9081-3829fe04ed06)

## Quick start

Run this in a browser module with a bundler such as Vite:

```js
import { reactive } from "hydro-js/renderer";
import {
  BoxGeometry,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { createThreeRenderer } from "trydro";

const scene = new Scene();
const camera = new PerspectiveCamera(45, 1, 0.1, 100);
camera.position.z = 4;
const renderer = new WebGLRenderer();
renderer.setSize(320, 320);
renderer.domElement.setAttribute("role", "img");
renderer.domElement.setAttribute("aria-label", "A blue 3D cube");
document.body.append(renderer.domElement);

const geometry = new BoxGeometry();
const material = new MeshBasicMaterial({ color: "royalblue" });
const ui = createThreeRenderer();
const x = reactive(0);
const unmount = ui.mount(scene, () =>
  ui.h("mesh", {
    geometry,
    material,
    position: ui.bind(x, (value = 0) => [value, 0, 0]),
    rotation: [0.3, 0.5, 0],
  }),
);

renderer.setAnimationLoop(() => renderer.render(scene, camera));
x(0.5);
```

When tearing down the scene, stop the animation loop and call `unmount()` to detach the mounted objects and unsubscribe bindings. Dispose of your geometry, materials, and renderer yourself once they're no longer shared or in use.

## API

- `createThreeRenderer(catalogue?)` returns Hydro's `h`, `bind`, `block`, and `mount`. `h` infers the tag and prop types from the catalogue; use it within a mount or block builder. Bindings update properties in a microtask; `block` replaces a branch while preserving sibling order.
- `createThreeHost(catalogue?)` returns the Three.js host for direct use with `createRenderer` from `hydro-js/renderer`.
- `createThreeCanvas(options)` is an optional browser helper. It appends a supplied renderer's canvas, awaits WebGPU initialization, handles resize/DPR, supports continuous or demand rendering, controls, frame callbacks, raycast-based pointer callbacks (with optional frame-coalesced pointer moves), and canvas accessibility attributes, then returns an async cleanup handle.
- `createThreeOffscreen(options)` configures an `OffscreenCanvas` renderer with explicit dimensions and pixel ratio. Its handle exposes `resize()`, `invalidate()`, and async cleanup without DOM or event handling.
- `disposeThreeResources(resources)` disposes only the explicitly supplied resources (deduplicated); it never walks objects or guesses ownership.
- `loadThreeAsset(loader, url, options?)` wraps Three.js `loadAsync` loaders with progress and abort-result handling. `setThreeInstanceTransform(mesh, index, transform)` updates one `InstancedMesh` transform and marks its matrix buffer dirty.
- `Catalogue`, `ThreeProps`, `Transform`, `ThreeRenderer`, and the canvas/loader/instance helper types are available as type exports.

The built-in tags are `object3d`, `group`, and `mesh`. Add or override tags by passing a catalogue of zero-argument factories that each return a fresh `Object3D`, `BufferGeometry`, or `Material`. Factory return types infer both valid tags and their props:

```ts
const ui = createThreeRenderer({
  light: () => new AmbientLight(0xffffff, 0.8),
  boxGeometry: () => new BoxGeometry(2, 2, 2),
  surface: () => new MeshStandardMaterial(),
});

ui.h("light", { color: "royalblue", intensity: 1.2 });
ui.h("boxGeometry", { attach: "geometry" });
```

Non-`Object3D` catalogue nodes must be nested under an `Object3D` and specify `attach`. Geometry attaches to `geometry`; materials attach to `material` or to a material slot such as `material.0`. Attachment paths must already exist and be writable. Removing an attachment restores the previous value if that attachment still occupies the slot. A prop can override an attachment; clearing the override skips any saved attachments that have since been removed. If a new attachment fails while applying nested props or refreshing morph targets, Trydro restores the previous resource, nested prop values, and morph state.

Factories must create a fresh node for each mounted node; resource props and attached resources remain caller-owned and are never disposed by Trydro. Reusing the same geometry or material in multiple meshes is supported, but mutations to explicitly shared resources are shared too.

| Prop                   | Value                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `position`             | `Vector3` or `[x, y, z]`                                                                     |
| `rotation`             | `Euler` or `[x, y, z, order?]`; angles are in radians                                        |
| `scale`                | `Vector3`, `[x, y, z]`, or a uniform number                                                  |
| `transform`            | An object with any of the three transform fields; omitted fields are left unchanged          |
| `quaternion`           | `Quaternion` or `[x, y, z, w]`; copied into the existing quaternion                          |
| `geometry`, `material` | Mesh, Line, or Points: `BufferGeometry` and `Material` or `Material[]`, respectively         |
| `layers`               | `Layers` or a signed or unsigned 32-bit mask; written to the existing `layers.mask`          |
| Other math props       | Existing `Color`, `Euler`, `Vector2/3/4`, `Quaternion`, or `Matrix3/4` properties; see below |
| Other props            | Existing writable properties, such as `name`, `visible`, or `renderOrder`                    |

Math properties are updated in place, preserving Three.js references and callbacks. Pass a matching math instance or an array of the appropriate length. Vectors also accept a uniform number; colors accept a CSS color string, a hex number, or an RGB array in Three.js's working color space. RGB arrays may exceed 1 for HDR values. Matrix arrays use Three.js's column-major order. For example, a catalogue-created light accepts `{ color: "royalblue" }`, and any object accepts `{ up: [0, 0, 1] }`.

Use dot-separated paths to patch existing nested properties reactively, for example `"shadow.mapSize": [1024, 1024]`, `"shadow.bias": -0.001`, `"target.position": [1, 2, 3]`, `"material.roughness": 0.4`, or `"material.color": "orange"`. Paths can continue through math objects, such as `"scale.x"`. Math values still use their setters; `Layers` values still update the existing mask. Built-in meshes have independent default resources; explicitly shared resources remain shared.

Paths must resolve when first set. Active nested props follow replaced or restored parents, and wait if a replacement temporarily lacks the path. Trydro snapshots each target on first write and restores all touched targets when the prop is unset or its branch unmounts. Paths do not construct missing objects or invoke arbitrary methods, and property names containing literal dots are not addressable.

Changing a camera's `fov`, `aspect`, `near`, `far`, `left`, `right`, `top`, `bottom`, `zoom`, `filmGauge`, or `filmOffset` calls `updateProjectionMatrix()`. The optional canvas helper updates `PerspectiveCamera.aspect` when resized; if you manage resizing yourself, update the camera's aspect or frustum and call `updateProjectionMatrix()`.

Setting a bound `position`, `rotation`, `scale`, or `transform` prop to `undefined` resets the affected transform to its identity. Setting a bound resource or other prop (including nested props and `quaternion`) to `undefined` restores its value before Trydro set it; math defaults are saved by value. Geometry changes rebuild morph targets for meshes, lines, and points. Trydro does not automatically dispose of resources.

### Optional browser application helper

For an interactive scene, keep a native control available for the same action as the pointer interaction:

```html
<div id="app">
  <button id="toggle-cube" type="button">Hide cube</button>
  <button id="toggle-animation" type="button">Pause animation</button>
</div>
```

```js
import { createThreeCanvas } from "trydro";

const container = document.querySelector("#app");
const toggleButton = document.querySelector("#toggle-cube");
const animationButton = document.querySelector("#toggle-animation");
const cube = scene.children[0];
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
let animationPaused = false;
let app;
const updateAnimationButton = () => {
  if (motionPreference.matches) {
    animationButton.textContent = "Animation paused by preference";
    animationButton.disabled = true;
  } else {
    animationButton.disabled = false;
    animationButton.textContent = animationPaused
      ? "Resume animation"
      : "Pause animation";
  }
};
const toggleCube = () => {
  cube.visible = !cube.visible;
  toggleButton.textContent = cube.visible ? "Hide cube" : "Show cube";
  app?.invalidate();
};
toggleButton.addEventListener("click", toggleCube);
const toggleAnimation = () => {
  animationPaused = !animationPaused;
  updateAnimationButton();
};
animationButton.addEventListener("click", toggleAnimation);
updateAnimationButton();

const createApp = () =>
  createThreeCanvas({
    container,
    renderer, // WebGLRenderer or WebGPURenderer (the helper awaits init())
    scene,
    camera,
    accessibility: {
      label: "3D scene",
      description: "A blue cube. Use the Hide cube button to toggle it.",
      role: "img",
    },
    renderMode: motionPreference.matches ? "demand" : "always",
    onFrame: ({ delta }) => {
      if (!motionPreference.matches && !animationPaused)
        advanceAnimations(delta);
    },
    pointerMoveMode: "frame",
    onPointer: ({ nativeEvent, intersections }) => {
      if (nativeEvent.type === "click" && intersections[0]?.object === cube)
        toggleCube();
    },
  });
app = await createApp();

let modeChange = Promise.resolve();
const handleMotionPreferenceChange = () => {
  updateAnimationButton();
  modeChange = modeChange.then(async () => {
    await app.dispose();
    app = await createApp();
  });
};
motionPreference.addEventListener("change", handleMotionPreferenceChange);

// Later: stop rendering, detach the canvas, and release opted-in resources.
motionPreference.removeEventListener("change", handleMotionPreferenceChange);
toggleButton.removeEventListener("click", toggleCube);
animationButton.removeEventListener("click", toggleAnimation);
await modeChange;
await app.dispose();
```

Give the container its own layout dimensions. The helper sizes the canvas in CSS pixels and scales the drawing buffer by device pixel ratio, capped at 2 by default. Configure `maxPixelRatio` to change the cap. The drawing buffer follows device pixel ratio changes even when the container's CSS size stays the same. A `PerspectiveCamera` aspect ratio is updated automatically; other camera projection setup remains yours. `onPointer` receives `pointerdown`, `pointerup`, `pointermove`, `pointercancel`, and `click` events. It reports intersections but does not stop propagation or prevent the browser's default behavior.

The canvas label describes the scene; it does not expose individual scene objects or their actions. Keep interactive actions available through native HTML controls as in the example, and treat pointer callbacks as an additional input method. `pointerMoveMode: "frame"` coalesces pointer-move raycasts to the latest event per animation frame and flushes a pending move before down, up, cancel, or click events. The default `"immediate"` mode delivers every pointer move.

Set `renderMode: "demand"` to render only after initial setup, resize, pointer input, a control change, or an explicit `app.invalidate()`. Demand rendering requires `requestAnimationFrame`. The default `"always"` mode retains the continuous renderer animation loop. For nonessential animation, initialize `renderMode` from `matchMedia("(prefers-reduced-motion: reduce)").matches` and skip app-owned animation updates while that preference matches. If the preference changes while running, dispose and recreate the helper with the new mode; the renderer remains caller-owned unless `disposeRenderer` is enabled. Optional controls can expose `update(delta)`, `dispose()`, and `"change"` event methods; `update` runs before each rendered frame, while `disposeControls: true` opts into control cleanup.

Use the loader helper with any Three.js loader that implements `loadAsync`:

```ts
const gltf = await loadThreeAsset(new GLTFLoader(), "/scene.glb", {
  signal: abortController.signal,
  onProgress: (event) => console.log(event.loaded),
});
```

An abort signal does not interrupt a loader's network request. It rejects the returned promise immediately with `signal.reason`; if the loader later resolves, `disposeOnAbort` is called for the late asset. Cleanup failures are logged because the returned promise has already rejected. Normal result ownership and disposal remain with the caller.

For accessible canvas use, provide `accessibility: { label, description, role, tabIndex }` and optionally `onKeyDown`. Trydro restores the canvas's original accessibility attributes on disposal. The label describes the canvas, not individual scene objects; keyboard navigation and meaningful scene descriptions remain application responsibilities.

`setThreeInstanceTransform(instancedMesh, index, { position, rotation, scale })` starts from the instance's current matrix, changes only the supplied transform parts, calls `setMatrixAt`, and marks `instanceMatrix.needsUpdate`. Validate/update instance bounds yourself when the changed transforms make the existing bounds insufficient.

The helper does not own the renderer or controls by default. Set `disposeRenderer: true` or `disposeControls: true` to opt in, and pass an explicit `resources` iterable for resources it should dispose on teardown. Repeated `dispose()` calls return the same promise, and resource disposal waits for the animation loop to stop. Text nodes, declarative DOM events, and constructor `args` are not provided; use catalogue factories for constructor arguments.

### Offscreen canvas rendering

Keep an HTML canvas and native controls in the page for accessibility and input, wire the controls to the same app actions as pointer callbacks, and only transfer the canvas when worker rendering is available:

```html
<button id="toggle-cube" type="button">Toggle cube</button>
<div id="app" style="width: 100%; height: 20rem">
  <canvas
    style="display: block; width: 100%; height: 100%"
    role="img"
    aria-label="A 3D scene"
  ></canvas>
</div>
```

```js
import { WebGLRenderer } from "three";
import { createThreeCanvas } from "trydro";

const container = document.querySelector("#app");
const canvas = container.querySelector("canvas");
const accessibility = {
  label: "3D scene",
  description: "A 3D scene with keyboard-accessible controls.",
  role: "img",
};
canvas.setAttribute("role", accessibility.role);
canvas.setAttribute("aria-label", accessibility.label);
canvas.setAttribute("aria-description", accessibility.description);

const supportsOffscreen =
  typeof Worker !== "undefined" &&
  typeof OffscreenCanvas !== "undefined" &&
  typeof HTMLCanvasElement !== "undefined" &&
  "transferControlToOffscreen" in HTMLCanvasElement.prototype;

const startOnMainThread = async (targetCanvas) => {
  const renderer = new WebGLRenderer({ canvas: targetCanvas });
  try {
    return await createThreeCanvas({
      container,
      renderer,
      scene: createScene(),
      camera: createCamera(),
      accessibility,
      disposeRenderer: true,
    });
  } catch (error) {
    renderer.dispose();
    throw error;
  }
};

let disposeApp;
if (!supportsOffscreen) {
  const app = await startOnMainThread(canvas);
  disposeApp = () => app.dispose();
} else {
  const worker = new Worker(new URL("./scene-worker.js", import.meta.url), {
    type: "module",
  });
  const offscreen = canvas.transferControlToOffscreen();
  const getSize = (dpr = window.devicePixelRatio || 1) => ({
    width: Math.max(1, container.clientWidth),
    height: Math.max(1, container.clientHeight),
    pixelRatio: Math.min(dpr, 2),
  });
  let resizeObserver;
  let resolutionQuery;
  let observedDpr;
  let ready = false;
  let stopped = false;
  let fallbackApp;
  const forwardSize = () => {
    if (stopped) return;
    const dpr = window.devicePixelRatio || 1;
    if (dpr !== observedDpr && typeof window.matchMedia === "function") {
      // Rearm at the actual DPR, even when the value sent to the worker is capped.
      resolutionQuery?.removeEventListener("change", forwardSize);
      resolutionQuery = window.matchMedia(`(resolution: ${dpr}dppx)`);
      resolutionQuery.addEventListener("change", forwardSize);
      observedDpr = dpr;
    }
    worker.postMessage({ type: "resize", ...getSize(dpr) });
  };
  const stopWatchingSize = () => {
    stopped = true;
    resizeObserver?.disconnect();
    window.removeEventListener("resize", forwardSize);
    resolutionQuery?.removeEventListener("change", forwardSize);
  };
  const startFallback = () => {
    if (stopped) return;
    stopWatchingSize();
    worker.terminate();
    // A transferred canvas cannot be reused for a main-thread context.
    const replacement = canvas.cloneNode(false);
    canvas.replaceWith(replacement);
    fallbackApp = startOnMainThread(replacement).catch((error) => {
      console.error("Main-thread renderer fallback failed", error);
    });
  };
  worker.addEventListener("message", ({ data }) => {
    if (data.type === "error") startFallback();
    else if (data.type === "ready" && !stopped) {
      ready = true;
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(forwardSize);
        resizeObserver.observe(container);
      }
      window.addEventListener("resize", forwardSize);
      forwardSize();
    } else if (data.type === "disposed") worker.terminate();
  });
  worker.addEventListener("error", startFallback, { once: true });
  worker.postMessage({ type: "init", canvas: offscreen, ...getSize() }, [
    offscreen,
  ]);

  disposeApp = async () => {
    if (fallbackApp) return (await fallbackApp)?.dispose();
    if (stopped) return;
    stopWatchingSize();
    if (ready) worker.postMessage({ type: "dispose" });
    else worker.terminate();
  };
}

// Keep disposeApp and call it when the application is torn down.
```

In `scene-worker.js`, build the scene and camera in the worker, then pass the transferred canvas to the worker-side renderer:

```js
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { createThreeOffscreen } from "trydro";

let app;
self.addEventListener("message", async ({ data }) => {
  if (data.type === "init") {
    try {
      const { canvas, width, height, pixelRatio } = data;
      const renderer = new WebGLRenderer({ canvas });
      const scene = new Scene();
      const camera = new PerspectiveCamera(45, width / height, 0.1, 100);
      camera.position.z = 4;
      app = await createThreeOffscreen({
        canvas,
        renderer,
        scene,
        camera,
        width,
        height,
        pixelRatio,
        renderMode: "demand",
      });
      self.postMessage({ type: "ready" });
    } catch (error) {
      self.postMessage({
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  } else if (app && data.type === "resize") {
    app.resize(data.width, data.height, data.pixelRatio);
  } else if (app && data.type === "invalidate") {
    app.invalidate();
  } else if (app && data.type === "dispose") {
    await app.dispose();
    self.postMessage({ type: "disposed" });
  }
});
```

The container and HTML canvas have their own CSS dimensions because the worker only sizes the drawing buffer. The page sends the current DPR at startup, capped at 2, and forwards changes even when the CSS dimensions stay the same. Demand mode renders after setup, when the size or capped DPR changes, and on `app.invalidate()`; the worker must provide `requestAnimationFrame`.

The helper does not create the worker, forward messages or input events, manage controls, or add accessibility semantics. Call `await disposeApp()` during teardown so any pending main-thread fallback can finish and be disposed. On the worker path, teardown removes the sizing listeners and terminates an initializing worker or asks a ready worker to dispose before termination. If worker initialization fails after transfer, replace the HTML canvas before creating a main-thread renderer. The example opts into disposing the main-thread renderer; renderer and resource disposal remain opt-in via `disposeRenderer` and `resources`.

### Three.js integration details

These are responsibilities to make explicit, not claims that every other wrapper misses them:

- **Renderers (WebGL, WebGPU, HDR):** the host creates no rendering context and only edits the scene graph, so the same mounted scene renders with `WebGLRenderer` and `WebGPURenderer` from `three/webgpu`, including its WebGL 2 fallback. With `WebGPURenderer`, `await renderer.init()` (or use `setAnimationLoop`) before rendering, and use node materials such as `MeshStandardNodeMaterial` when you need TSL. HDR is renderer- and material-owned: `WebGPURenderer` renders internally to `HalfFloatType` buffers by default, `outputType: HalfFloatType` requests an extended-range canvas on supporting displays, and HDR environments (`HDRLoader`, EXR) are set on your scene or materials. Trydro does not clamp colors.
- **Color management:** CSS/hex colors go through `Color.set`, while RGB arrays are working-space components. Texture color spaces and output/tone-mapping choices remain application-owned. See [Three.js color management](https://threejs.org/manual/#en/color-management).
- **Matrices and rotation:** Euler rotation and quaternion are coupled by Three.js. Avoid competing bindings to both. If supplying `matrix`, set `matrixAutoUpdate: false` to prevent transforms overwriting it, and manage world-matrix updates when disabling their automatic updates. See [matrix transformations](https://threejs.org/manual/#en/matrix-transformations).
- **Light targets:** `DirectionalLight` and `SpotLight` aim at `light.target`. Add the target to the scene, or update its matrices, when moving it. See [DirectionalLight](https://threejs.org/docs/pages/DirectionalLight.html).
- **GPU updates and bounds:** editing buffer/instance data can require `needsUpdate` and recomputing bounding volumes. These are explicit Three.js operations, not automatic effects of every property assignment. See [updating things](https://threejs.org/manual/#en/how-to-update-things) and [BufferAttribute](https://threejs.org/docs/pages/BufferAttribute.html).
- **Resource lifetime:** detaching an Object3D does not free geometries, materials, textures, or render targets. Dispose each only after its last consumer is done. See [Three.js disposal](https://threejs.org/manual/#en/how-to-dispose-of-objects).

## Development

```sh
npm ci
npm run format:check
npm test
npm pack --dry-run
```

`npm run build` emits ESM and declarations into `dist/`. `npm pack` builds the package before assembling the tarball.

When upgrading Three.js, update the `three` peer range and `@types/three` together, refresh the lockfile, and run `npm ci && npm test` against the new versions. The tests exercise scene transforms and raycasting, morph-target swaps, camera projection, layers, color conversion including HDR values, and object interoperability between `three` and `three/webgpu` on the CPU. They do not start a GPU renderer.
