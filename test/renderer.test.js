import assert from "node:assert/strict";
import { test } from "node:test";
import { reactive } from "hydro-js/renderer";
import {
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  Vector3,
} from "three";
import { createThreeHost, createThreeRenderer } from "trydro";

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
