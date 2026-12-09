import { createRenderer, type RendererHost } from "hydro-js/renderer";
import {
  BufferGeometry,
  Euler,
  type EulerOrder,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Vector3,
} from "three";

export type Catalogue = Readonly<Record<string, () => Object3D>>;
type Vector = readonly [number, number, number] | Vector3;
type Rotation = readonly [number, number, number, EulerOrder?] | Euler;
export interface Transform {
  position?: Vector;
  rotation?: Rotation;
  scale?: Vector | number;
}

type ObjectHost = RendererHost<Object3D, Object3D, Object3D, Object3D>;
export type ThreeRenderer = ReturnType<
  typeof createRenderer<Object3D, Object3D, Object3D, Object3D>
>;

function setVector(
  target: Vector3,
  value: Vector | number | undefined,
  rest = 0,
) {
  if (value === undefined) target.set(rest, rest, rest);
  else if (typeof value === "number") target.setScalar(value);
  else if (value instanceof Vector3) target.copy(value);
  else target.set(value[0], value[1], value[2]);
}

function setRotation(target: Euler, value: Rotation | undefined) {
  if (value === undefined) target.set(0, 0, 0, Euler.DEFAULT_ORDER);
  else if (value instanceof Euler) target.copy(value);
  else target.set(value[0], value[1], value[2], value[3]);
}

/**
 * A hydro-js renderer host for Three.js scene graphs. Tags map to Object3D
 * factories; props are applied with Three's own setters and never touch the DOM.
 */
export function createThreeHost(extra: Catalogue = {}): ObjectHost {
  // Meshes are born with a shared placeholder so `geometry`/`material` props
  // replace it without a throwaway BufferGeometry and material per mesh.
  const geometry = new BufferGeometry();
  const material = new MeshBasicMaterial();
  const catalogue: Catalogue = {
    object3d: () => new Object3D(),
    group: () => new Group(),
    mesh: () => new Mesh(geometry, material),
    ...extra,
  };
  const defaults = new WeakMap<Object3D, Map<string, unknown>>();

  function setProp(node: Object3D, name: string, next: unknown) {
    if (!(name in node)) throw new TypeError(`Unknown Three.js prop: ${name}`);
    let original = defaults.get(node);
    const reset = next === undefined;
    if (reset) {
      if (!original?.has(name)) return;
      next = original.get(name);
    } else {
      if (!original) {
        original = new Map();
        defaults.set(node, original);
      }
      if (!original.has(name)) original.set(name, Reflect.get(node, name));
    }
    if (!Reflect.set(node, name, next))
      throw new TypeError(`Three.js prop is not writable: ${name}`);
    if (reset) original?.delete(name);
  }

  return {
    createElement(tag) {
      const create = Object.hasOwn(catalogue, tag) ? catalogue[tag] : undefined;
      if (!create) throw new TypeError(`Unknown Three.js element: <${tag}>`);
      return create();
    },
    createText() {
      throw new TypeError("Three.js scenes cannot contain text");
    },
    createAnchor() {
      const anchor = new Object3D();
      anchor.visible = false;
      return anchor;
    },
    insert(parent, node, before) {
      if (before && before.parent !== parent)
        throw new TypeError("The insertion anchor must belong to the parent");
      if (before === node) return;
      parent.add(node);
      if (!before) return;
      const { children } = parent;
      const current = children.indexOf(node);
      const anchor = children.indexOf(before);
      if (current < 0 || anchor < 0)
        throw new TypeError("The node and insertion anchor must be siblings");
      children.splice(current, 1);
      children.splice(anchor - Number(current < anchor), 0, node);
    },
    remove(parent, node) {
      parent.remove(node);
    },
    setText() {
      throw new TypeError("Three.js scenes cannot contain text");
    },
    patchProp(node, name, _previous, next) {
      switch (name) {
        case "transform": {
          const { position, rotation, scale } = (next ?? {}) as Transform;
          if (next === undefined || position !== undefined)
            setVector(node.position, position);
          if (next === undefined || rotation !== undefined)
            setRotation(node.rotation, rotation);
          if (next === undefined || scale !== undefined)
            setVector(node.scale, scale, 1);
          return;
        }
        case "position":
          setVector(node.position, next as Vector | undefined);
          return;
        case "rotation":
          setRotation(node.rotation, next as Rotation | undefined);
          return;
        case "scale":
          setVector(node.scale, next as Vector | number | undefined, 1);
          return;
        case "geometry":
        case "material": {
          if (!(node instanceof Mesh))
            throw new TypeError(
              `Three.js prop "${name}" is only valid on a mesh`,
            );
          if (name === "geometry") {
            if (next != null && !(next instanceof BufferGeometry))
              throw new TypeError("geometry must be a Three.js BufferGeometry");
            setProp(node, name, next ?? undefined);
            node.morphTargetInfluences = undefined;
            node.morphTargetDictionary = undefined;
            node.updateMorphTargets();
          } else {
            if (
              next != null &&
              !(next instanceof Material) &&
              !(
                Array.isArray(next) &&
                next.every((entry) => entry instanceof Material)
              )
            )
              throw new TypeError(
                "material must be a Three.js Material or Material array",
              );
            setProp(node, name, next ?? undefined);
          }
          return;
        }
        default:
          setProp(node, name, next);
      }
    },
  };
}

export function createThreeRenderer(extra?: Catalogue): ThreeRenderer {
  return createRenderer(createThreeHost(extra));
}
