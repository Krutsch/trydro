import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test } from "node:test";
import { reactive } from "hydro-js/renderer";
import {
  BoxGeometry,
  BufferGeometry,
  DirectionalLight,
  Euler,
  Float32BufferAttribute,
  Group,
  Layers,
  Line,
  LineBasicMaterial,
  Matrix4,
  Matrix3,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Quaternion,
  Raycaster,
  Scene,
  SphereGeometry,
  InstancedMesh,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import {
  BufferGeometry as WebGPUBufferGeometry,
  Mesh as WebGPUMesh,
  MeshBasicNodeMaterial,
} from "three/webgpu";
import {
  createThreeCanvas,
  createThreeHost,
  createThreeOffscreen,
  createThreeRenderer,
  disposeThreeResources,
  loadThreeAsset,
  setThreeInstanceTransform,
} from "trydro";

test("reactive transform patches preserve node identity and accept zero scale", async () => {
  const scene = new Scene();
  const revision = reactive(0);
  const ui = createThreeRenderer();
  const unmount = ui.mount(scene, () =>
    ui.h("group", {
      transform: ui.bind(revision, (value) => {
        if (value === 0) {
          return {
            position: new Vector3(1, 2, 3),
            rotation: [0, 1, 0, "ZYX"],
            scale: 2,
          };
        }
        if (value === 1) return { scale: 0 };
      }),
    }),
  );

  const [group] = scene.children;
  assert.ok(group instanceof Group);
  assert.deepEqual(group.scale.toArray(), [2, 2, 2]);
  revision(1);
  await Promise.resolve();
  assert.equal(scene.children[0], group);
  assert.deepEqual(group.scale.toArray(), [0, 0, 0]);
  assert.deepEqual(group.position.toArray(), [1, 2, 3]);
  assert.deepEqual(group.rotation.toArray(), [0, 1, 0, "ZYX"]);

  revision(2);
  await Promise.resolve();
  assert.deepEqual(group.position.toArray(), [0, 0, 0]);
  assert.deepEqual(group.rotation.toArray(), [0, 0, 0, Euler.DEFAULT_ORDER]);
  assert.deepEqual(group.scale.toArray(), [1, 1, 1]);
  unmount();
  revision(0);
  await Promise.resolve();
  assert.equal(group.parent, null);
  assert.deepEqual(group.position.toArray(), [0, 0, 0]);
});

test("block replacement keeps siblings ordered and rejects a foreign anchor", async () => {
  const scene = new Scene();
  const visible = reactive(false);
  const ui = createThreeRenderer();
  const unmount = ui.mount(scene, () => [
    ui.h("object3d", { name: "first" }),
    ui.block(visible, (show) =>
      show
        ? [ui.h("object3d", { name: "a" }), ui.h("object3d", { name: "b" })]
        : null,
    ),
    ui.h("object3d", { name: "last" }),
  ]);
  const visibleNames = () =>
    scene.children.filter((node) => node.visible).map((node) => node.name);

  visible(true);
  await Promise.resolve();
  assert.deepEqual(visibleNames(), ["first", "a", "b", "last"]);
  visible(false);
  await Promise.resolve();
  assert.deepEqual(visibleNames(), ["first", "last"]);

  const node = new Object3D();
  assert.throws(
    () => createThreeHost().insert(scene, node, new Object3D()),
    /insertion anchor/,
  );
  assert.equal(node.parent, null);
  assert.deepEqual(visibleNames(), ["first", "last"]);
  unmount();
  assert.deepEqual(scene.children, []);
});

test("raycasts follow a reactive parent transform through the mounted scene", async () => {
  const scene = new Scene();
  const x = reactive(3);
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const ui = createThreeRenderer();
  const unmount = ui.mount(scene, () =>
    ui.h(
      "group",
      {
        position: ui.bind(x, (value = 0) => [value, 0, 0]),
        quaternion: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
      },
      ui.h("mesh", { geometry, material, position: [2, 0, 0] }),
    ),
  );

  const [mesh] = scene.children[0].children;
  const ray = new Raycaster(new Vector3(3, 2, 5), new Vector3(0, 0, -1));
  scene.updateMatrixWorld();
  assert.equal(ray.intersectObject(scene, true)[0]?.object, mesh);

  x(5);
  await Promise.resolve();
  scene.updateMatrixWorld();
  assert.equal(ray.intersectObject(scene, true).length, 0);
  ray.ray.origin.x = 5;
  assert.equal(ray.intersectObject(scene, true)[0]?.object, mesh);

  unmount();
  assert.equal(ray.intersectObject(scene, true).length, 0);
});

test("catalogue objects and mesh resources from three/webgpu interoperate with three", () => {
  const scene = new Scene();
  const geometry = new WebGPUBufferGeometry();
  const material = new MeshBasicNodeMaterial();
  const mesh = new WebGPUMesh();
  const ui = createThreeRenderer({ webgpuMesh: () => mesh });
  const unmount = ui.mount(scene, () =>
    ui.h("webgpuMesh", { geometry, material }),
  );

  assert.equal(scene.children[0], mesh);
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
  unmount();
  assert.equal(mesh.parent, null);
});

test("unsetting mesh props restores factory resources and rebuilds morph targets", async () => {
  const scene = new Scene();
  const originalGeometry = new BufferGeometry();
  const originalMaterial = new MeshBasicMaterial();
  const geometry = new BufferGeometry();
  geometry.morphAttributes.position = [
    new Float32BufferAttribute([0, 0, 0], 3),
  ];
  const material = new MeshBasicMaterial({ color: "red" });
  const changed = reactive(true);
  const ui = createThreeRenderer({
    customMesh() {
      const mesh = new Mesh(originalGeometry, originalMaterial);
      mesh.name = "factory";
      return mesh;
    },
  });
  const unmount = ui.mount(scene, () =>
    ui.h("customMesh", {
      geometry: ui.bind(changed, (value) => (value ? geometry : undefined)),
      material: [material],
      name: "mounted",
    }),
  );

  const [mesh] = scene.children;
  assert.ok(mesh instanceof Mesh);
  assert.equal(mesh.geometry, geometry);
  assert.deepEqual(mesh.material, [material]);
  assert.deepEqual(mesh.morphTargetInfluences, [0]);

  changed(false);
  await Promise.resolve();
  assert.equal(mesh.geometry, originalGeometry);
  assert.equal(mesh.morphTargetInfluences, undefined);
  assert.equal(mesh.morphTargetDictionary, undefined);
  unmount();
  assert.equal(mesh.material, originalMaterial);
  assert.equal(mesh.name, "factory");
});

test("math props preserve object identity and restore factory values on reset", async () => {
  const scene = new Scene();
  const node = new Object3D();
  node.up.set(0, 0, 1);
  node.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.5);
  node.matrix.makeTranslation(1, 2, 3);
  const original = {
    up: node.up.clone(),
    quaternion: node.quaternion.clone(),
    matrix: node.matrix.clone(),
  };
  const references = {
    up: node.up,
    quaternion: node.quaternion,
    matrix: node.matrix,
  };
  const changed = reactive(true);
  const quaternion = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1);
  const ui = createThreeRenderer({ custom: () => node });
  const unmount = ui.mount(scene, () =>
    ui.h("custom", {
      up: ui.bind(changed, (value) => (value ? [1, 0, 0] : undefined)),
      quaternion: ui.bind(changed, (value) => (value ? quaternion : undefined)),
      matrix: [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 5, 6, 7, 1],
      matrixAutoUpdate: false,
    }),
  );
  assert.equal(node.up, references.up);
  assert.equal(node.quaternion, references.quaternion);
  assert.equal(node.matrix, references.matrix);
  assert.deepEqual(node.up.toArray(), [1, 0, 0]);
  assert.ok(node.quaternion.equals(quaternion));
  assert.notEqual(node.rotation.x, 0);
  scene.updateMatrixWorld();
  assert.deepEqual(node.getWorldPosition(new Vector3()).toArray(), [5, 6, 7]);
  assert.deepEqual(node.getWorldScale(new Vector3()).toArray(), [2, 3, 4]);

  changed(false);
  await Promise.resolve();
  assert.ok(node.up.equals(original.up));
  assert.ok(node.quaternion.equals(original.quaternion));
  assert.ok(
    quaternion.equals(
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1),
    ),
  );
  unmount();
  assert.ok(node.matrix.equals(original.matrix));
  assert.equal(node.matrixAutoUpdate, true);
});

test("math setters copy values, reject incompatible input, and restore snapshots", () => {
  const host = createThreeHost();
  const light = new DirectionalLight("blue");
  const color = light.color;
  const original = color.clone();
  host.patchProp(light, "color", undefined, "#808080");
  assert.equal(light.color, color);
  const linearMidtone = 0.2158605;
  for (const channel of color.toArray()) {
    assert.ok(
      Math.abs(channel - linearMidtone) < 1e-6,
      `expected an sRGB midtone converted to linear, got ${channel}`,
    );
  }
  host.patchProp(light, "color", "#808080", [0.1, 0.2, 0.3]);
  assert.deepEqual(color.toArray(), [0.1, 0.2, 0.3]);
  host.patchProp(light, "color", null, undefined);
  assert.ok(color.equals(original));

  const node = new Object3D();
  for (const [target, value] of [
    [new Vector2(1, 2), [3, 4]],
    [new Vector4(1, 2, 3, 4), 0],
    [new Quaternion(), [1, 0, 0, 0]],
    [new Matrix3(), new Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9)],
    [new Euler(0.1, 0.2, 0.3), [1, 2, 3, "ZYX"]],
  ]) {
    node.custom = target;
    const snapshot = target.clone();
    host.patchProp(node, "custom", undefined, value);
    assert.equal(node.custom, target);
    assert.notDeepEqual(target.toArray(), snapshot.toArray());
    host.patchProp(node, "custom", value, undefined);
    assert.deepEqual(target.toArray(), snapshot.toArray());
  }
  for (const value of [[1, 2], new Array(4), new Vector3(), null, {}]) {
    assert.throws(
      () => host.patchProp(node, "quaternion", undefined, value),
      /Invalid Three.js math value/,
    );
    assert.deepEqual(node.quaternion.toArray(), [0, 0, 0, 1]);
  }
});

test("swapping geometry replaces named morph targets without disposing caller-owned resources", async () => {
  for (const [Constructor, MaterialConstructor] of [
    [Mesh, MeshBasicMaterial],
    [Line, LineBasicMaterial],
    [Points, PointsMaterial],
  ]) {
    const scene = new Scene();
    const node = new Constructor();
    const originalGeometry = node.geometry;
    const originalMaterial = node.material;
    const geometry = new BufferGeometry();
    const stretch = new Float32BufferAttribute([1, 0, 0], 3);
    stretch.name = "stretch";
    geometry.morphAttributes.position = [stretch];
    const replacement = new BufferGeometry();
    const lift = new Float32BufferAttribute([0, 1, 0], 3);
    lift.name = "lift";
    const drop = new Float32BufferAttribute([0, -1, 0], 3);
    drop.name = "drop";
    replacement.morphAttributes.position = [lift, drop];
    const material = new MaterialConstructor();
    let disposed = 0;
    geometry.addEventListener("dispose", () => disposed++);
    replacement.addEventListener("dispose", () => disposed++);
    material.addEventListener("dispose", () => disposed++);
    const step = reactive(0);
    const ui = createThreeRenderer({ custom: () => node });
    const unmount = ui.mount(scene, () =>
      ui.h("custom", {
        geometry: ui.bind(step, (value) =>
          value === 0 ? geometry : value === 1 ? replacement : undefined,
        ),
        material: [material],
      }),
    );
    assert.equal(node.geometry, geometry);
    assert.deepEqual(node.material, [material]);
    assert.deepEqual(node.morphTargetInfluences, [0]);
    assert.deepEqual(node.morphTargetDictionary, { stretch: 0 });
    node.morphTargetInfluences[0] = 0.75;

    step(1);
    await Promise.resolve();
    assert.equal(node.geometry, replacement);
    assert.deepEqual(node.morphTargetInfluences, [0, 0]);
    assert.deepEqual(node.morphTargetDictionary, { lift: 0, drop: 1 });

    step(2);
    await Promise.resolve();
    assert.equal(node.geometry, originalGeometry);
    assert.equal(node.morphTargetInfluences, undefined);
    assert.equal(node.morphTargetDictionary, undefined);
    unmount();
    assert.equal(node.material, originalMaterial);
    assert.equal(disposed, 0);
    assert.equal(node.parent, null);
  }
});

test("catalogue factories reject unsupported results", () => {
  const host = createThreeHost({ invalid: () => ({}) });
  assert.throws(
    () => host.createElement("invalid"),
    /must create an Object3D, BufferGeometry, or Material/,
  );
});

test("geometry and material child nodes attach and restore parent resources", () => {
  const scene = new Scene();
  const originalGeometry = new BoxGeometry();
  const originalMaterial = new MeshBasicMaterial({ color: "red" });
  const geometry = new SphereGeometry();
  geometry.morphAttributes.position = [
    new Float32BufferAttribute([0, 0, 0], 3),
  ];
  const material = new MeshBasicMaterial({ color: "blue" });
  const ui = createThreeRenderer({
    customMesh: () => new Mesh(originalGeometry, originalMaterial),
    sphere: () => geometry,
    blue: () => material,
  });
  const unmount = ui.mount(scene, () =>
    ui.h(
      "customMesh",
      {},
      ui.h("sphere", { attach: "geometry" }),
      ui.h("blue", { attach: "material" }),
    ),
  );

  const [mesh] = scene.children;
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
  assert.deepEqual(mesh.morphTargetInfluences, [0]);
  unmount();
  assert.equal(mesh.geometry, originalGeometry);
  assert.equal(mesh.material, originalMaterial);
  assert.equal(mesh.morphTargetInfluences, undefined);
});

test("resource attachments can be reactively replaced inside a block", async () => {
  const scene = new Scene();
  const originalGeometry = new BoxGeometry();
  const geometries = [];
  const visible = reactive(false);
  const ui = createThreeRenderer({
    customMesh: () => new Mesh(originalGeometry, new MeshBasicMaterial()),
    geometry: () => {
      const geometry = new SphereGeometry();
      geometries.push(geometry);
      return geometry;
    },
  });
  const unmount = ui.mount(scene, () =>
    ui.h(
      "customMesh",
      {},
      ui.block(visible, (show) =>
        show ? ui.h("geometry", { attach: "geometry" }) : null,
      ),
    ),
  );
  const [mesh] = scene.children;
  assert.equal(mesh.geometry, originalGeometry);

  visible(true);
  await Promise.resolve();
  assert.equal(mesh.geometry, geometries[0]);
  visible(false);
  await Promise.resolve();
  assert.equal(mesh.geometry, originalGeometry);
  unmount();
});

test("nested material props follow attachments and restore both targets", async () => {
  const scene = new Scene();
  const original = new MeshBasicMaterial({ color: "red" });
  const attached = new MeshBasicMaterial({ color: "blue" });
  const paint = reactive("orange");
  const visible = reactive(true);
  const ui = createThreeRenderer({
    customMesh: () => new Mesh(new BoxGeometry(), original),
    surface: () => attached,
  });
  const unmount = ui.mount(scene, () =>
    ui.h(
      "customMesh",
      { "material.color": ui.bind(paint) },
      ui.block(visible, (show) =>
        show ? ui.h("surface", { attach: "material" }) : null,
      ),
    ),
  );
  const [mesh] = scene.children;
  assert.equal(mesh.material, attached);
  assert.equal(attached.color.getHexString(), "ffa500");

  paint("green");
  await Promise.resolve();
  assert.equal(attached.color.getHexString(), "008000");
  visible(false);
  await Promise.resolve();
  assert.equal(mesh.material, original);
  assert.equal(original.color.getHexString(), "008000");

  unmount();
  assert.equal(original.color.getHexString(), "ff0000");
  assert.equal(attached.color.getHexString(), "0000ff");
});

test("a rejected material attachment rolls back nested writes and snapshots", () => {
  const host = createThreeHost();
  const original = new MeshBasicMaterial();
  const attached = new MeshBasicMaterial();
  const incompatible = new MeshBasicMaterial({ color: "blue" });
  Object.defineProperty(incompatible, "opacity", { writable: false });
  const mesh = new Mesh(new BoxGeometry(), original);
  host.patchProp(mesh, "material.color", undefined, "orange");
  host.patchProp(mesh, "material.opacity", undefined, 0.5);
  for (const resource of [attached, incompatible])
    host.patchProp(resource, "attach", undefined, "material");
  host.insert(mesh, attached, null);

  assert.throws(
    () => host.insert(mesh, incompatible, null),
    /Three.js prop is not writable: material.opacity/,
  );
  assert.equal(mesh.material, attached);
  assert.equal(incompatible.color.getHexString(), "0000ff");
  incompatible.color.set("green");
  host.remove(mesh, attached);
  assert.equal(mesh.material, original);

  host.patchProp(mesh, "material.color", "orange", undefined);
  host.patchProp(mesh, "material.opacity", 0.5, undefined);
  assert.equal(incompatible.color.getHexString(), "008000");
  host.insert(mesh, incompatible, null);
  assert.equal(mesh.material, incompatible);
  host.remove(mesh, incompatible);
  assert.equal(mesh.material, original);
});

test("a rejected geometry attachment preserves the current morph state", () => {
  class MorphMesh extends Mesh {
    updateMorphTargets() {
      if (!this.geometry.morphAttributes.position)
        throw new Error("This mesh requires morph positions");
      super.updateMorphTargets();
    }
  }

  const host = createThreeHost();
  const original = new BoxGeometry();
  const stretch = new Float32BufferAttribute([1, 0, 0], 3);
  stretch.name = "stretch";
  original.morphAttributes.position = [stretch];
  const mesh = new MorphMesh(original);
  mesh.morphTargetInfluences[0] = 0.75;
  const rejected = new BoxGeometry();
  host.patchProp(rejected, "attach", undefined, "geometry");

  assert.throws(
    () => host.insert(mesh, rejected, null),
    /This mesh requires morph positions/,
  );
  assert.equal(mesh.geometry, original);
  assert.deepEqual(mesh.morphTargetInfluences, [0.75]);
  assert.deepEqual(mesh.morphTargetDictionary, { stretch: 0 });
});

test("material attachments restore a prop that displaced an earlier attachment", () => {
  for (const removeEarlierFirst of [true, false]) {
    const host = createThreeHost();
    const original = new MeshBasicMaterial();
    const replacement = new MeshBasicMaterial();
    const earlier = new MeshBasicMaterial();
    const later = new MeshBasicMaterial();
    const mesh = new Mesh(new BoxGeometry(), original);
    for (const resource of [earlier, later])
      host.patchProp(resource, "attach", undefined, "material");

    host.patchProp(mesh, "material", undefined, original);
    host.insert(mesh, earlier, null);
    host.patchProp(mesh, "material", original, replacement);
    host.insert(mesh, later, null);
    assert.equal(mesh.material, later);

    if (removeEarlierFirst) host.remove(mesh, earlier);
    host.remove(mesh, later);
    assert.equal(mesh.material, replacement);
    if (!removeEarlierFirst) host.remove(mesh, earlier);

    host.insert(mesh, earlier, null);
    host.remove(mesh, earlier);
    assert.equal(mesh.material, replacement);
    host.patchProp(mesh, "material", replacement, undefined);
    assert.equal(mesh.material, original);
  }
});

test("clearing a material override restores only still-mounted attachments", async () => {
  for (const removeEarlierBeforeReset of [false, true]) {
    const original = new MeshBasicMaterial();
    const replacement = new MeshBasicMaterial();
    const earlier = new MeshBasicMaterial();
    const later = new MeshBasicMaterial();
    const scene = new Scene();
    const override = reactive(false);
    const showEarlier = reactive(true);
    const showLater = reactive(false);
    const ui = createThreeRenderer({
      customMesh: () => new Mesh(new BoxGeometry(), original),
      earlier: () => earlier,
      later: () => later,
    });
    const unmount = ui.mount(scene, () =>
      ui.h(
        "customMesh",
        {
          material: ui.bind(override, (active) =>
            active ? replacement : undefined,
          ),
        },
        ui.block(showEarlier, (show) =>
          show ? ui.h("earlier", { attach: "material" }) : null,
        ),
        ui.block(showLater, (show) =>
          show ? ui.h("later", { attach: "material" }) : null,
        ),
      ),
    );
    const [mesh] = scene.children;
    assert.equal(mesh.material, earlier);

    override(true);
    await Promise.resolve();
    assert.equal(mesh.material, replacement);
    showLater(true);
    await Promise.resolve();
    assert.equal(mesh.material, later);

    if (removeEarlierBeforeReset) {
      showEarlier(false);
      await Promise.resolve();
      assert.equal(mesh.material, later);
    }
    override(false);
    await Promise.resolve();
    const restored = removeEarlierBeforeReset ? original : earlier;
    assert.equal(mesh.material, restored);
    showLater(false);
    await Promise.resolve();
    assert.equal(mesh.material, restored);
    if (!removeEarlierBeforeReset) {
      showEarlier(false);
      await Promise.resolve();
    }
    assert.equal(mesh.material, original);
    unmount();
  }
});

test("material slot attachments restore the arrays they modified", async () => {
  const scene = new Scene();
  const original = new MeshBasicMaterial();
  const replacement = new MeshBasicMaterial();
  const first = new MeshBasicMaterial();
  const second = new MeshBasicMaterial();
  const originalSlots = [original];
  const replacementSlots = [replacement];
  const replace = reactive(false);
  const showFirst = reactive(true);
  const showSecond = reactive(false);
  const ui = createThreeRenderer({
    customMesh: () => new Mesh(new BoxGeometry(), originalSlots),
    first: () => first,
    second: () => second,
  });
  const unmount = ui.mount(scene, () =>
    ui.h(
      "customMesh",
      {
        material: ui.bind(replace, (next) =>
          next ? replacementSlots : originalSlots,
        ),
      },
      ui.block(showFirst, (show) =>
        show ? ui.h("first", { attach: "material.0" }) : null,
      ),
      ui.block(showSecond, (show) =>
        show ? ui.h("second", { attach: "material.0" }) : null,
      ),
    ),
  );
  const [mesh] = scene.children;
  assert.equal(originalSlots[0], first);

  replace(true);
  showSecond(true);
  await Promise.resolve();
  assert.equal(mesh.material, replacementSlots);
  assert.equal(replacementSlots[0], second);

  showSecond(false);
  await Promise.resolve();
  assert.equal(replacementSlots[0], replacement);
  assert.equal(originalSlots[0], first);
  showFirst(false);
  await Promise.resolve();
  assert.equal(originalSlots[0], original);
  assert.equal(replacementSlots[0], replacement);
  unmount();
});

test("material slots restore values stored in reactive arrays", () => {
  const scene = new Scene();
  const original = new MeshBasicMaterial();
  const attached = new MeshBasicMaterial();
  const slots = reactive([original]);
  const ui = createThreeRenderer({ surface: () => attached });
  const unmount = ui.mount(scene, () =>
    ui.h(
      "mesh",
      { material: ui.bind(slots) },
      ui.h("surface", { attach: "material.0" }),
    ),
  );
  const stored = scene.children[0].material;
  assert.equal(stored[0].uuid, attached.uuid);
  unmount();
  assert.equal(stored[0].uuid, original.uuid);
});

test("camera projection props refresh the cached projection matrix", async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const ortho = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const original = camera.projectionMatrix.clone();
  const wide = reactive(true);
  const ui = createThreeRenderer({ camera: () => camera, ortho: () => ortho });
  const unmount = ui.mount(scene, () => [
    ui.h("camera", {
      fov: ui.bind(wide, (value) => (value ? 90 : undefined)),
      aspect: 2,
    }),
    ui.h("ortho", { zoom: 4 }),
  ]);
  const expected = new PerspectiveCamera(90, 2, 0.1, 100);
  assert.ok(camera.projectionMatrix.equals(expected.projectionMatrix));
  const zoomed = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  zoomed.zoom = 4;
  zoomed.updateProjectionMatrix();
  assert.ok(ortho.projectionMatrix.equals(zoomed.projectionMatrix));

  wide(false);
  await Promise.resolve();
  assert.equal(camera.fov, 50);
  unmount();
  assert.equal(camera.aspect, 1);
  assert.ok(camera.projectionMatrix.equals(original));
});

test("layers are written as a mask, keep their instance, and affect raycasts", () => {
  const host = createThreeHost();
  const scene = new Scene();
  const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  scene.add(mesh);
  scene.updateMatrixWorld();
  const layers = mesh.layers;
  const ray = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1));

  host.patchProp(mesh, "layers", undefined, 0b100);
  assert.equal(mesh.layers, layers);
  assert.equal(layers.mask, 0b100);
  assert.equal(ray.intersectObject(scene, true).length, 0);
  ray.layers.enable(2);
  assert.equal(ray.intersectObject(scene, true)[0]?.object, mesh);

  const other = new Layers();
  other.set(3);
  host.patchProp(mesh, "layers", 0b100, other);
  assert.equal(layers.mask, 0b1000);
  host.patchProp(mesh, "layers", other, undefined);
  assert.equal(layers.mask, 1);
  for (const value of [-0x8000_0001, 0x1_0000_0000, 1.5, "1", {}])
    assert.throws(
      () => host.patchProp(mesh, "layers", undefined, value),
      /Layers instance or a bit mask/,
    );
  assert.equal(mesh.layers, layers);
});

test("signed layer masks are accepted and restored on unmount", () => {
  const node = new Object3D();
  node.layers.enableAll();
  const originalMask = node.layers.mask;
  const highLayer = new Layers();
  highLayer.disableAll();
  highLayer.enable(31);
  const ui = createThreeRenderer({ custom: () => node });
  const unmount = ui.mount(new Scene(), () =>
    ui.h("custom", { layers: highLayer.mask }),
  );
  assert.equal(node.layers.mask, highLayer.mask);
  unmount();
  assert.equal(node.layers.mask, originalMask);
  assert.equal(node.parent, null);
});

test("color arrays keep HDR channel values above one", () => {
  const host = createThreeHost();
  const light = new DirectionalLight();
  host.patchProp(light, "color", undefined, [4, 2, 0.5]);
  assert.deepEqual(light.color.toArray(), [4, 2, 0.5]);
});

test("nested props keep built-in mesh defaults independent", () => {
  const scene = new Scene();
  const ui = createThreeRenderer();
  const unmount = ui.mount(scene, () => [
    ui.h("mesh", { "material.color": "red", "geometry.name": "first" }),
    ui.h("mesh", { "material.color": "blue" }),
  ]);
  const [first, second] = scene.children;
  assert.equal(first.material.color.getHexString(), "ff0000");
  assert.equal(second.material.color.getHexString(), "0000ff");
  assert.equal(first.geometry.name, "first");
  assert.equal(second.geometry.name, "");

  unmount();
  assert.equal(first.material.color.getHexString(), "ffffff");
  assert.equal(second.material.color.getHexString(), "ffffff");
  assert.equal(first.geometry.name, "");
});

test("nested props follow replacement materials and restore every target on unmount", async () => {
  const scene = new Scene();
  const originalMaterial = new MeshStandardMaterial({
    roughness: 0.6,
    color: "red",
  });
  const replacementMaterial = new MeshStandardMaterial({
    roughness: 0.8,
    color: "blue",
  });
  const materialIndex = reactive(0);
  const roughness = reactive(0.25);
  const x = reactive(1);
  const geometry = new BoxGeometry();
  const factoryMaterial = new MeshBasicMaterial();
  const ui = createThreeRenderer({
    custom: () => new Mesh(geometry, factoryMaterial),
  });
  const unmount = ui.mount(scene, () =>
    ui.h("custom", {
      material: ui.bind(materialIndex, (value) =>
        value === 0
          ? originalMaterial
          : value === 1
            ? replacementMaterial
            : undefined,
      ),
      "material.roughness": ui.bind(roughness),
      "material.color": "#00ff00",
      "scale.x": ui.bind(x),
    }),
  );
  const mesh = scene.children[0];
  assert.equal(mesh.material, originalMaterial);
  assert.equal(originalMaterial.roughness, 0.25);
  assert.deepEqual(originalMaterial.color.toArray(), [0, 1, 0]);
  assert.equal(mesh.scale.x, 1);

  materialIndex(1);
  await Promise.resolve();
  assert.equal(mesh.material, replacementMaterial);
  assert.equal(replacementMaterial.roughness, 0.25);
  assert.deepEqual(replacementMaterial.color.toArray(), [0, 1, 0]);
  roughness(0.4);
  x(3);
  await Promise.resolve();
  assert.equal(replacementMaterial.roughness, 0.4);
  assert.equal(mesh.scale.x, 3);

  materialIndex(2);
  await Promise.resolve();
  assert.equal(mesh.material, factoryMaterial);
  assert.deepEqual(factoryMaterial.color.toArray(), [0, 1, 0]);
  roughness(0.5);
  await Promise.resolve();
  assert.equal(factoryMaterial.roughness, undefined);
  materialIndex(1);
  await Promise.resolve();
  assert.equal(replacementMaterial.roughness, 0.5);

  unmount();
  assert.equal(mesh.material, factoryMaterial);
  assert.equal(originalMaterial.roughness, 0.6);
  assert.deepEqual(originalMaterial.color.toArray(), [1, 0, 0]);
  assert.equal(replacementMaterial.roughness, 0.8);
  assert.deepEqual(replacementMaterial.color.toArray(), [0, 0, 1]);
  assert.deepEqual(factoryMaterial.color.toArray(), [1, 1, 1]);
  assert.equal(mesh.scale.x, 1);
  assert.equal(mesh.parent, null);
});

test("nested target position and shadow settings can be set and reset", () => {
  const host = createThreeHost();
  const light = new DirectionalLight();
  const originalTarget = light.target.position.clone();
  const originalMapSize = light.shadow.mapSize.clone();
  host.patchProp(light, "target.position", undefined, [1, 2, 3]);
  host.patchProp(light, "shadow.mapSize", undefined, [512, 256]);
  host.patchProp(light, "shadow.bias", undefined, -0.001);
  assert.deepEqual(light.target.position.toArray(), [1, 2, 3]);
  assert.deepEqual(light.shadow.mapSize.toArray(), [512, 256]);
  assert.equal(light.shadow.bias, -0.001);

  host.patchProp(light, "target.position", [1, 2, 3], undefined);
  host.patchProp(light, "shadow.mapSize", [512, 256], undefined);
  host.patchProp(light, "shadow.bias", -0.001, undefined);
  assert.ok(light.target.position.equals(originalTarget));
  assert.ok(light.shadow.mapSize.equals(originalMapSize));
  assert.equal(light.shadow.bias, 0);

  assert.throws(
    () => host.patchProp(light, "shadow.__proto__.bias", undefined, 1),
    /Invalid Three.js prop path/,
  );
  assert.throws(
    () => host.patchProp(light, "shadow.unknown.bias", undefined, 1),
    /Unknown Three.js prop path/,
  );
});

test("canvas application resizes, renders frames, raycasts pointer events, and cleans owned resources", async () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalPixelRatio = globalThis.devicePixelRatio;
  const originalWindow = globalThis.window;
  const browserWindow = new EventTarget();
  let resolutionQuery;
  browserWindow.matchMedia = (media) =>
    (resolutionQuery = Object.assign(new EventTarget(), { media }));
  globalThis.window = browserWindow;
  let resizeCallback;
  let observerDisconnected = false;
  globalThis.devicePixelRatio = 3;
  globalThis.ResizeObserver = class {
    constructor(callback) {
      resizeCallback = callback;
    }
    observe(target) {
      this.target = target;
    }
    disconnect() {
      observerDisconnected = true;
    }
  };

  class Canvas extends EventTarget {
    parentElement = null;
    width = 300;
    height = 150;
    style = {};
    attributes = new Map();
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name, value) {
      this.attributes.set(name, value);
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    getBoundingClientRect() {
      return {
        left: 0,
        top: 0,
        width: Number.parseFloat(this.style.width) || this.width,
        height: Number.parseFloat(this.style.height) || this.height,
      };
    }
  }
  const canvas = new Canvas();
  const container = {
    clientWidth: 100,
    clientHeight: 50,
    appendChild(child) {
      this.child = child;
      child.parentElement = this;
      return child;
    },
    removeChild(child) {
      this.child = null;
      child.parentElement = null;
      return child;
    },
  };
  let animationLoop;
  let pixelRatio;
  let size;
  const pixelRatioCalls = [];
  const sizeCalls = [];
  let renders = 0;
  let rendererDisposals = 0;
  let stopRequests = 0;
  const stopping = Promise.withResolvers();
  const renderer = {
    domElement: canvas,
    async init() {},
    setPixelRatio(value) {
      pixelRatio = value;
      pixelRatioCalls.push(value);
      if (size) {
        canvas.width = size[0] * value;
        canvas.height = size[1] * value;
      }
    },
    setSize(width, height, updateStyle) {
      size = [width, height];
      sizeCalls.push([width, height, updateStyle]);
      canvas.width = width * pixelRatio;
      canvas.height = height * pixelRatio;
      if (updateStyle) {
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
      }
    },
    setAnimationLoop(callback) {
      if (callback === null) {
        stopRequests++;
        return stopping.promise.then(() => {
          animationLoop = null;
        });
      }
      animationLoop = callback;
    },
    render() {
      renders++;
    },
    dispose() {
      rendererDisposals++;
    },
  };
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = 5;
  const scene = new Scene();
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, material);
  scene.add(mesh);
  let pointerHits = [];
  const frames = [];

  try {
    const app = await createThreeCanvas({
      container,
      renderer,
      scene,
      camera,
      onFrame: (frame) => frames.push(frame),
      onPointer: (event) => {
        pointerHits = event.intersections.map(
          (intersection) => intersection.object,
        );
      },
      resources: [geometry, material, geometry],
      disposeRenderer: true,
    });
    assert.deepEqual(size, [100, 50]);
    assert.equal(pixelRatio, 2);
    assert.deepEqual([canvas.width, canvas.height], [200, 100]);
    assert.deepEqual(canvas.style, { width: "100px", height: "50px" });
    assert.equal(camera.aspect, 2);
    assert.equal(canvas.parentElement, container);
    assert.equal(resizeCallback && typeof resizeCallback, "function");
    resizeCallback();
    assert.deepEqual(sizeCalls, [[100, 50, true]]);
    assert.deepEqual(pixelRatioCalls, [2]);

    animationLoop(1000);
    animationLoop(1016);
    assert.deepEqual(
      frames.map(({ delta }) => delta),
      [0, 0.016],
    );
    assert.equal(renders, 2);

    const pointerEvent = new Event("pointerdown");
    Object.defineProperties(pointerEvent, {
      clientX: { value: 50 },
      clientY: { value: 25 },
    });
    canvas.dispatchEvent(pointerEvent);
    assert.ok(pointerHits.length > 0);
    assert.ok(pointerHits.every((hit) => hit === mesh));

    const changeDevicePixelRatio = (value) => {
      const query = resolutionQuery;
      assert.equal(
        query?.media,
        `(resolution: ${globalThis.devicePixelRatio}dppx)`,
      );
      globalThis.devicePixelRatio = value;
      query.dispatchEvent(new Event("change"));
      assert.equal(getEventListeners(query, "change").length, 0);
    };
    changeDevicePixelRatio(2.5);
    assert.deepEqual(pixelRatioCalls, [2]);
    changeDevicePixelRatio(1.5);
    assert.deepEqual(pixelRatioCalls, [2, 1.5]);
    assert.deepEqual([canvas.width, canvas.height], [150, 75]);
    assert.deepEqual(canvas.style, { width: "100px", height: "50px" });

    globalThis.devicePixelRatio = 1;
    browserWindow.dispatchEvent(new Event("resize"));
    assert.deepEqual(sizeCalls, [[100, 50, true]]);
    assert.deepEqual(pixelRatioCalls, [2, 1.5, 1]);
    assert.equal(camera.aspect, 2);

    container.clientWidth = 200;
    resizeCallback();
    assert.deepEqual(size, [200, 50]);
    assert.deepEqual(sizeCalls, [
      [100, 50, true],
      [200, 50, true],
    ]);
    assert.deepEqual([canvas.width, canvas.height], [200, 50]);
    assert.deepEqual(canvas.style, { width: "200px", height: "50px" });
    assert.equal(camera.aspect, 4);

    let geometryDisposals = 0;
    let materialDisposals = 0;
    let reentrantDisposal;
    geometry.addEventListener("dispose", () => {
      if (++geometryDisposals === 1) reentrantDisposal = app.dispose();
    });
    material.addEventListener("dispose", () => materialDisposals++);
    const disposal = app.dispose();
    assert.equal(app.dispose(), disposal);
    await Promise.resolve();
    assert.equal(stopRequests, 1);
    assert.equal(geometryDisposals, 0);
    assert.equal(materialDisposals, 0);
    assert.equal(rendererDisposals, 0);
    animationLoop(1032);
    assert.equal(renders, 2);
    stopping.resolve();
    await disposal;
    assert.equal(reentrantDisposal, disposal);
    assert.equal(stopRequests, 1);
    assert.equal(animationLoop, null);
    assert.equal(container.child, null);
    assert.equal(canvas.parentElement, null);
    assert.equal(observerDisconnected, true);
    assert.equal(getEventListeners(resolutionQuery, "change").length, 0);
    assert.equal(getEventListeners(browserWindow, "resize").length, 0);
    assert.equal(rendererDisposals, 1);
    assert.equal(geometryDisposals, 1);
    assert.equal(materialDisposals, 1);
  } finally {
    if (originalResizeObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = originalResizeObserver;
    if (originalPixelRatio === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = originalPixelRatio;
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

test("demand canvas renders on invalidation and wires controls and accessibility", async () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const queued = new Map();
  let nextFrame = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const id = ++nextFrame;
    queued.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => queued.delete(id);

  class Canvas extends EventTarget {
    parentElement = null;
    attributes = new Map();
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name, value) {
      this.attributes.set(name, value);
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 100 };
    }
  }
  const canvas = new Canvas();
  const container = {
    clientWidth: 100,
    clientHeight: 100,
    appendChild(child) {
      this.child = child;
      child.parentElement = this;
    },
    removeChild(child) {
      this.child = null;
      child.parentElement = null;
    },
  };
  let renders = 0;
  let updates = 0;
  let keyEvents = 0;
  let animationLoopCalls = 0;
  let controlDisposals = 0;
  const changeHandlers = new Set();
  const control = {
    update() {
      updates++;
    },
    dispose() {
      controlDisposals++;
    },
    addEventListener(_type, listener) {
      changeHandlers.add(listener);
    },
    removeEventListener(_type, listener) {
      changeHandlers.delete(listener);
    },
  };
  const renderer = {
    domElement: canvas,
    setPixelRatio() {},
    setSize() {},
    setAnimationLoop() {
      animationLoopCalls++;
    },
    render() {
      renders++;
    },
    dispose() {},
  };
  const flushFrame = (time) => {
    const [id, callback] = queued.entries().next().value;
    queued.delete(id);
    callback(time);
  };

  try {
    const app = await createThreeCanvas({
      container,
      renderer,
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      renderMode: "demand",
      controls: [control],
      disposeControls: true,
      accessibility: {
        label: "Interactive scene",
        description: "A test scene",
        tabIndex: 0,
      },
      onKeyDown: () => keyEvents++,
    });
    assert.equal(renders, 0);
    assert.equal(canvas.getAttribute("aria-label"), "Interactive scene");
    assert.equal(canvas.getAttribute("aria-description"), "A test scene");
    assert.equal(canvas.getAttribute("tabindex"), "0");
    canvas.dispatchEvent(new Event("keydown"));
    assert.equal(keyEvents, 1);

    flushFrame(10);
    assert.equal(renders, 1);
    assert.equal(updates, 1);
    app.invalidate();
    app.invalidate();
    assert.equal(queued.size, 1);
    flushFrame(26);
    assert.equal(renders, 2);
    assert.equal(updates, 2);

    for (const listener of changeHandlers) listener();
    assert.equal(queued.size, 1);
    await app.dispose();
    assert.equal(queued.size, 0);
    assert.equal(changeHandlers.size, 0);
    assert.equal(controlDisposals, 1);
    assert.equal(animationLoopCalls, 0);
    assert.equal(canvas.getAttribute("aria-label"), null);
    assert.equal(container.child, null);
  } finally {
    if (originalRequestAnimationFrame === undefined)
      delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalCancelAnimationFrame === undefined)
      delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  }
});

test("frame-coalesced pointer moves keep the latest position and cancel on disposal", async () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const queued = new Map();
  let nextFrame = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const id = ++nextFrame;
    queued.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => queued.delete(id);

  const canvas = new EventTarget();
  canvas.parentElement = null;
  canvas.getAttribute = () => null;
  canvas.setAttribute = () => {};
  canvas.removeAttribute = () => {};
  canvas.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 100,
    height: 100,
  });
  const container = {
    clientWidth: 100,
    clientHeight: 100,
    appendChild(child) {
      child.parentElement = this;
    },
    removeChild(child) {
      child.parentElement = null;
    },
  };
  const renderer = {
    domElement: canvas,
    setPixelRatio() {},
    setSize() {},
    setAnimationLoop() {},
    render() {},
    dispose() {},
  };
  const events = [];
  const flushFrame = (time) => {
    const [id, callback] = queued.entries().next().value;
    queued.delete(id);
    callback(time);
  };

  try {
    const app = await createThreeCanvas({
      container,
      renderer,
      scene: new Scene(),
      camera: new PerspectiveCamera(),
      renderMode: "demand",
      pointerMoveMode: "frame",
      onPointer: ({ nativeEvent }) =>
        events.push([nativeEvent.type, nativeEvent.clientX]),
    });
    flushFrame(0);

    const dispatch = (type, clientX) => {
      const event = new Event(type);
      Object.defineProperty(event, "clientX", { value: clientX });
      Object.defineProperty(event, "clientY", { value: 50 });
      canvas.dispatchEvent(event);
    };
    dispatch("pointermove", 10);
    dispatch("pointermove", 20);
    assert.deepEqual(events, []);
    assert.equal(queued.size, 1);

    dispatch("pointerup", 30);
    assert.deepEqual(events, [
      ["pointermove", 20],
      ["pointerup", 30],
    ]);
    flushFrame(16);

    dispatch("pointermove", 40);
    assert.equal(queued.size, 1);
    await app.dispose();
    assert.equal(queued.size, 0);
    assert.deepEqual(events, [
      ["pointermove", 20],
      ["pointerup", 30],
    ]);
  } finally {
    if (originalRequestAnimationFrame === undefined)
      delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalCancelAnimationFrame === undefined)
      delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  }
});

test("offscreen helper resizes without CSS styles and demand-renders updates", async () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const queued = new Map();
  let nextFrame = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const id = ++nextFrame;
    queued.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => queued.delete(id);

  const canvas = {};
  const sizes = [];
  const pixelRatios = [];
  const frames = [];
  let renders = 0;
  let animationLoopCalls = 0;
  const renderer = {
    domElement: canvas,
    setPixelRatio(value) {
      pixelRatios.push(value);
    },
    setSize(width, height, updateStyle) {
      sizes.push([width, height, updateStyle]);
    },
    setAnimationLoop() {
      animationLoopCalls++;
    },
    render() {
      renders++;
    },
    dispose() {},
  };
  const flushFrame = (time) => {
    const [id, callback] = queued.entries().next().value;
    queued.delete(id);
    callback(time);
  };
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);

  try {
    const app = await createThreeOffscreen({
      canvas,
      renderer,
      scene: new Scene(),
      camera,
      width: 320,
      height: 200,
      pixelRatio: 2,
      renderMode: "demand",
      onFrame: (frame) => frames.push(frame),
    });
    assert.deepEqual(sizes, [[320, 200, false]]);
    assert.deepEqual(pixelRatios, [2]);
    assert.equal(camera.aspect, 1.6);
    assert.equal(queued.size, 1);
    flushFrame(10);
    assert.equal(renders, 1);

    app.resize(320, 200, 2);
    assert.deepEqual(sizes, [[320, 200, false]]);
    assert.deepEqual(pixelRatios, [2]);
    app.resize(320, 200, 1.5);
    assert.deepEqual(sizes, [[320, 200, false]]);
    assert.deepEqual(pixelRatios, [2, 1.5]);
    app.resize(640, 360, 1.5);
    app.invalidate();
    assert.deepEqual(sizes, [
      [320, 200, false],
      [640, 360, false],
    ]);
    assert.deepEqual(pixelRatios, [2, 1.5]);
    assert.equal(camera.aspect, 640 / 360);
    assert.equal(queued.size, 1);
    flushFrame(26);
    assert.deepEqual(
      frames.map(({ delta }) => delta),
      [0, 0.016],
    );
    assert.equal(renders, 2);

    app.invalidate();
    const disposal = app.dispose();
    await disposal;
    assert.equal(queued.size, 0);
    assert.equal(animationLoopCalls, 0);
  } finally {
    if (originalRequestAnimationFrame === undefined)
      delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    if (originalCancelAnimationFrame === undefined)
      delete globalThis.cancelAnimationFrame;
    else globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  }
});

test("loader helper reports progress and immediately rejects while disposing late results", async () => {
  const { promise, resolve: resolveLoad } = Promise.withResolvers();
  let progressHandler;
  let disposed = 0;
  const controller = new AbortController();
  const loader = {
    loadAsync(_url, onProgress) {
      progressHandler = onProgress;
      return promise;
    },
  };
  let progress;
  const loading = loadThreeAsset(loader, "/asset.glb", {
    signal: controller.signal,
    onProgress: (event) => {
      progress = event;
    },
    disposeOnAbort: () => disposed++,
  });
  const event = new Event("progress");
  progressHandler(event);
  assert.equal(progress, event);
  const reason = new DOMException("The load timed out", "TimeoutError");
  controller.abort(reason);
  await assert.rejects(loading, (error) => error === reason);
  assert.equal(disposed, 0);
  resolveLoad({});
  await Promise.resolve();
  assert.equal(disposed, 1);
});

test("loader aborts immediately during synchronous progress", async () => {
  const { promise, resolve: resolveLoad } = Promise.withResolvers();
  const controller = new AbortController();
  const reason = new Error("Cancelled during progress");
  const loading = loadThreeAsset(
    {
      loadAsync(_url, onProgress) {
        onProgress(new Event("progress"));
        return promise;
      },
    },
    "/asset.glb",
    {
      signal: controller.signal,
      onProgress: () => controller.abort(reason),
    },
  );

  const result = await Promise.race([
    loading.catch((error) => error),
    new Promise((resolve) => setImmediate(resolve)),
  ]);
  assert.equal(result, reason);
  resolveLoad({});
});

test("late asset cleanup failures are reported without unhandled rejections", async ({
  mock,
}) => {
  const report = mock.method(console, "error", () => {});
  const failure = new Error("Cleanup failed");
  const disposers = [
    () => {
      throw failure;
    },
    () => Promise.reject(failure),
  ];

  for (const disposeOnAbort of disposers) {
    const { promise, resolve: resolveLoad } = Promise.withResolvers();
    const controller = new AbortController();
    const loading = loadThreeAsset({ loadAsync: () => promise }, "/asset.glb", {
      signal: controller.signal,
      disposeOnAbort,
    });
    controller.abort();
    await assert.rejects(
      loading,
      (error) => error === controller.signal.reason,
    );
    resolveLoad({});
  }

  await new Promise(setImmediate);
  assert.deepEqual(
    report.mock.calls.map((call) => call.arguments[1]),
    [failure, failure],
  );
});

test("instance transform helper updates one instance and validates indices", async () => {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
  setThreeInstanceTransform(mesh, 1, {
    position: [1, 2, 3],
    scale: 2,
  });
  const matrix = new Matrix4();
  mesh.getMatrixAt(1, matrix);
  assert.deepEqual(matrix.elements.slice(12, 15), [1, 2, 3]);
  assert.equal(mesh.instanceMatrix.version, 1);
  assert.throws(
    () => setThreeInstanceTransform(mesh, 2, {}),
    /within the InstancedMesh count/,
  );
});

test("resource disposal is opt-in, deduplicated and attempts every resource", () => {
  const calls = [];
  const shared = { dispose: () => calls.push("shared") };
  const failure = {
    dispose: () => {
      calls.push("failure");
      throw new Error("failed");
    },
  };
  const last = { dispose: () => calls.push("last") };
  assert.throws(
    () => disposeThreeResources([shared, shared, failure, last]),
    AggregateError,
  );
  assert.deepEqual(calls, ["shared", "failure", "last"]);
});
