import {
  BoxGeometry,
  DirectionalLight,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createRenderer, reactive } from "hydro-js/renderer";
import {
  createThreeHost,
  createThreeOffscreen,
  createThreeRenderer,
  loadThreeAsset,
  type ThreeCanvasControls,
} from "trydro";

const ui = createThreeRenderer({
  geometry: () => new BoxGeometry(),
  light: () => new DirectionalLight(),
});

ui.h("light", { color: "royalblue", "shadow.bias": -0.001 });
ui.h("mesh", { "material.color": "orange" });
ui.h("mesh", { "material.0.color": "orange" });
const x = reactive(0);
ui.h("mesh", { position: ui.bind(x, (value = 0) => [value, 0, 0]) });
ui.h("light", { "shadow.bias": ui.bind(x) });
ui.h("mesh", {
  transform: { scale: 2 },
  material: new MeshStandardMaterial(),
});
ui.h(
  "mesh",
  { position: [1, 2, 3], scale: 2 },
  ui.block(x, (value) =>
    value ? ui.h("geometry", { attach: "geometry" }) : null,
  ),
);
const direct = createRenderer(createThreeHost());
direct.h("mesh", {}, direct.h("mesh", {}));
const controls: ThreeCanvasControls = new OrbitControls(
  new PerspectiveCamera(),
  document.createElement("canvas"),
);
void controls;
void loadThreeAsset(new GLTFLoader(), "/scene.glb");
const offscreenCanvas = new OffscreenCanvas(100, 50);
const offscreenRenderer = new WebGLRenderer({ canvas: offscreenCanvas });
void createThreeOffscreen({
  canvas: offscreenCanvas,
  renderer: offscreenRenderer,
  scene: new Scene(),
  camera: new PerspectiveCamera(),
  width: 100,
  height: 50,
});

// @ts-expect-error catalogue tags are checked
ui.h("unknown");
// @ts-expect-error unknown and misspelled properties are rejected
ui.h("light", { colro: "red" });
// @ts-expect-error known properties retain their Three.js value type
ui.h("light", { intensity: "bright" });
// @ts-expect-error a material cannot be attached as geometry
ui.h("light", { attach: "material" });
