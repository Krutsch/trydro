# Trydro

Trydro is a small, declarative [Three.js](https://threejs.org/) scene renderer built on [Hydro's renderer API](https://github.com/Krutsch/hydro-js). Its core creates real Three.js objects, not DOM elements; bring your own scene, camera, renderer, and render loop, or opt into the browser canvas helper for resize, frames, and pointer raycasting.

## Install

Trydro is ESM-only and includes TypeScript declarations. Its peers are `hydro-js` 2.3.4 or later in the 2.3 line and `three` r187. Use the same copies of these peers in Trydro and in your app.

To try a local checkout with Node.js 22 or newer, run `npm ci && npm pack` in the Trydro directory, then install the generated `trydro-*.tgz` from your app. For a registry release, use `npm install trydro hydro-js@~2.3.4 three@~0.187.0`.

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

- `createThreeRenderer(catalogue?)` returns Hydro's `h`, `bind`, `block`, and `mount`. Use `h` within a mount or block builder. Bindings update properties in a microtask; `block` replaces a branch while preserving sibling order.
- `createThreeHost(catalogue?)` returns the Three.js host for direct use with `createRenderer` from `hydro-js/renderer`.
- `createThreeCanvas(options)` is an optional browser helper. It appends a supplied renderer's canvas, awaits WebGPU initialization, handles resize/DPR, runs frame callbacks and raycast-based pointer callbacks, and returns an async cleanup handle.
- `disposeThreeResources(resources)` disposes only the explicitly supplied resources (deduplicated); it never walks objects or guesses ownership.
- `Catalogue`, `Transform`, and `ThreeRenderer` are available as type exports.

The built-in tags are `object3d`, `group`, and `mesh`. Add or override tags by passing a catalogue of zero-argument factories that each return a fresh `Object3D`. For example, `createThreeRenderer({ light: () => new AmbientLight(0xffffff, 0.8) })` makes `"light"` available to `h`.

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

```js
import { createThreeCanvas } from "trydro";

const app = await createThreeCanvas({
  container: document.querySelector("#app"),
  renderer, // WebGLRenderer or WebGPURenderer (the helper awaits init())
  scene,
  camera,
  onFrame: ({ delta, elapsed }) => {
    // Update app-owned animation state; delta and elapsed are seconds.
  },
  onPointer: ({ nativeEvent, intersections }) => {
    // Raycast hits are sorted nearest-first.
  },
});

// Later: stop rendering, detach the canvas, and release opted-in resources.
await app.dispose();
```

Give the container its own layout dimensions. The helper sizes the canvas in CSS pixels and scales the drawing buffer by device pixel ratio, capped at 2 by default. Configure `maxPixelRatio` to change the cap. A `PerspectiveCamera` aspect ratio is updated automatically; other camera projection setup remains yours. `onPointer` receives `pointerdown`, `pointerup`, `pointermove`, `pointercancel`, and `click` events. It reports intersections but does not stop propagation or prevent the browser's default behavior.

The helper does not own the renderer by default. Set `disposeRenderer: true` to opt in, and pass an explicit `resources` iterable for resources it should dispose on teardown. Repeated `dispose()` calls return the same promise, and resource disposal waits for the animation loop to stop. Text nodes, declarative DOM events, loaders, controls, and constructor `args` are not provided; use catalogue factories for constructor arguments.

### Findings and implementation priorities

1. **Implemented: native math property semantics.** Other wrappers use setters/copying instead of replacing Three.js math references (see [R3F object properties](https://r3f.docs.pmnd.rs/api/objects)). Trydro now handles colors, quaternions, matrices, and other existing math properties, including restoring their original values.
2. **Implemented: resource parity beyond meshes.** Catalogue-created lines and points now accept geometry/material updates and rebuild morph targets, without changing the existing caller-owned disposal policy. Invalid catalogue results fail explicitly.
3. **Implemented: camera projection and layers.** Like Threlte and TresJS, camera projection props refresh the projection matrix. Like R3F, TresJS, and Angular Three, `layers` is written through its mask instead of replacing the `Layers` instance.
4. **Next: typed props/catalogues and non-Object3D attachment.** Hydro exposes string tags and unknown-valued props; constructor inference and property-path typing need a deliberate public API. Material and geometry child nodes and reusable existing objects require clear ownership semantics. Preserve compatibility with direct `createThreeHost()` use.
5. **Optional application layer: demand rendering, loaders, controls, instancing helpers, and accessibility.** The new canvas helper provides a basic continuous render loop and pointer raycasting; advanced scheduling and framework-style event propagation remain out of scope. Three.js objects such as cameras, lights, `InstancedMesh`, and `SkinnedMesh` can already be constructed with catalogue factories.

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
