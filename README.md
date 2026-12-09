# Trydro

Trydro is a small, declarative [Three.js](https://threejs.org/) scene renderer built on [Hydro's renderer API](https://github.com/Krutsch/hydro-js). It creates real Three.js objects, not DOM elements. You bring the scene, camera, renderer, and render loop; Trydro mounts and updates the scene graph.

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
- `Catalogue`, `Transform`, and `ThreeRenderer` are available as type exports.

The built-in tags are `object3d`, `group`, and `mesh`. Add or override tags by passing a catalogue of zero-argument factories that each return a fresh `Object3D`. For example, `createThreeRenderer({ light: () => new AmbientLight(0xffffff, 0.8) })` makes `"light"` available to `h`.

| Prop                   | Value                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `position`             | `Vector3` or `[x, y, z]`                                                            |
| `rotation`             | `Euler` or `[x, y, z, order?]`; angles are in radians                               |
| `scale`                | `Vector3`, `[x, y, z]`, or a uniform number                                         |
| `transform`            | An object with any of the three transform fields; omitted fields are left unchanged |
| `geometry`, `material` | Mesh-only: `BufferGeometry` and `Material` or `Material[]`, respectively            |
| Other props            | Existing writable properties, such as `name`, `visible`, or `renderOrder`           |

Setting a bound transform prop to `undefined` resets the affected transform to its identity. Setting a bound mesh resource or other prop to `undefined` restores its value before Trydro set it. Trydro does not dispose of your resources. Text nodes, DOM events, canvas components, frame hooks, and constructor `args` are not supported; use catalogue factories for constructor arguments.

## Development

```sh
npm ci
npm run format:check
npm test
npm pack --dry-run
```

`npm run build` emits ESM and declarations into `dist/`. `npm pack` builds the package before assembling the tarball.
