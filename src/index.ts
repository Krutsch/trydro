import { createRenderer, type RendererHost } from "hydro-js/renderer";
import {
  BufferGeometry,
  Color,
  Euler,
  type EulerOrder,
  Group,
  Layers,
  Line,
  Material,
  Matrix3,
  Matrix4,
  Mesh,
  Object3D,
  Points,
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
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

const projectionProps = new Set([
  "fov",
  "aspect",
  "near",
  "far",
  "left",
  "right",
  "top",
  "bottom",
  "zoom",
  "filmGauge",
  "filmOffset",
]);

function setLayers(target: Layers, value: unknown, name: string) {
  if (value instanceof Layers) target.mask = value.mask;
  else if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= -0x8000_0000 &&
    value <= 0xffff_ffff
  )
    target.mask = value;
  else
    throw new TypeError(
      `${name} must be a Three.js Layers instance or a bit mask`,
    );
}

type MathValue =
  Color | Euler | Matrix3 | Matrix4 | Quaternion | Vector2 | Vector3 | Vector4;

function isMathValue(value: unknown): value is MathValue {
  return (
    value instanceof Color ||
    value instanceof Euler ||
    value instanceof Matrix3 ||
    value instanceof Matrix4 ||
    value instanceof Quaternion ||
    value instanceof Vector2 ||
    value instanceof Vector3 ||
    value instanceof Vector4
  );
}

function isNumberArray(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    Array.from(value).every((entry: unknown) => typeof entry === "number")
  );
}

function isRotation(value: unknown): value is Rotation {
  return (
    value instanceof Euler ||
    (Array.isArray(value) &&
      (value.length === 3 || value.length === 4) &&
      Array.from(value.slice(0, 3)).every(
        (entry: unknown) => typeof entry === "number",
      ) &&
      (value[3] === undefined ||
        ["XYZ", "YZX", "ZXY", "XZY", "YXZ", "ZYX"].includes(value[3])))
  );
}

function setMathValue(target: MathValue, value: unknown, name: string) {
  if (target instanceof Color) {
    if (
      value instanceof Color ||
      typeof value === "string" ||
      typeof value === "number"
    ) {
      target.set(value);
      return;
    }
    if (isNumberArray(value, 3)) {
      target.fromArray(value);
      return;
    }
  } else if (target instanceof Euler) {
    if (isRotation(value)) {
      setRotation(target, value);
      return;
    }
  } else {
    if (
      isMathValue(value) &&
      !(value instanceof Color) &&
      !(value instanceof Euler) &&
      value.constructor === target.constructor
    ) {
      const array =
        value instanceof Matrix3 || value instanceof Matrix4
          ? value.elements
          : value.toArray();
      target.fromArray(array);
      return;
    }
    if (
      typeof value === "number" &&
      (target instanceof Vector2 ||
        target instanceof Vector3 ||
        target instanceof Vector4)
    ) {
      target.setScalar(value);
      return;
    }
    const length =
      target instanceof Matrix4
        ? 16
        : target instanceof Matrix3
          ? 9
          : target instanceof Vector2
            ? 2
            : target instanceof Vector3
              ? 3
              : 4;
    if (isNumberArray(value, length)) {
      target.fromArray(value);
      return;
    }
  }
  throw new TypeError(`Invalid Three.js math value for prop: ${name}`);
}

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
  const catalogue: Catalogue = {
    object3d: () => new Object3D(),
    group: () => new Group(),
    mesh: () => new Mesh(),
    ...extra,
  };
  const propsByNode = new WeakMap<
    Object3D,
    Map<string, { value: unknown; snapshots: Map<object, unknown> }>
  >();

  function resolveOwner(
    node: Object3D,
    path: string[],
    name: string,
    allowMissing: boolean,
  ) {
    let owner: object = node;
    for (const part of path.slice(0, -1)) {
      if (!(part in owner)) {
        if (allowMissing) return;
        throw new TypeError(`Unknown Three.js prop path: ${name}`);
      }
      const value: unknown = Reflect.get(owner, part);
      if (
        (typeof value !== "object" || value === null) &&
        typeof value !== "function"
      ) {
        if (allowMissing) return;
        throw new TypeError(`Cannot resolve Three.js prop path: ${name}`);
      }
      owner = value;
    }
    if (!(path.at(-1)! in owner)) {
      if (allowMissing) return;
      throw new TypeError(`Unknown Three.js prop: ${name}`);
    }
    return owner;
  }

  function setProp(
    node: Object3D,
    name: string,
    next: unknown,
    replay = false,
  ) {
    const path = name.split(".");
    if (
      path.some((part) =>
        ["", "__proto__", "prototype", "constructor"].includes(part),
      )
    )
      throw new TypeError(`Invalid Three.js prop path: ${name}`);

    let props = propsByNode.get(node);
    const state = props?.get(name);
    const key = path.at(-1)!;
    if (next === undefined) {
      if (!state) return;
      for (const [owner, value] of state.snapshots)
        setValue(owner, key, value, name);
      props?.delete(name);
    } else {
      const owner = resolveOwner(node, path, name, state !== undefined);
      if (!owner) {
        if (state) state.value = next;
        return;
      }

      const snapshots = state?.snapshots ?? new Map<object, unknown>();
      if (!snapshots.has(owner)) {
        const target: unknown = Reflect.get(owner, key);
        snapshots.set(
          owner,
          isMathValue(target)
            ? target.clone()
            : target instanceof Layers
              ? target.mask
              : target,
        );
      }
      setValue(owner, key, next, name);
      if (!props) {
        props = new Map();
        propsByNode.set(node, props);
      }
      props.set(name, { value: next, snapshots });
    }

    if (replay || !props) return;
    const prefix = `${name}.`;
    const descendants = [...props]
      .filter(([child]) => child.startsWith(prefix))
      .sort(([first], [second]) => first.length - second.length);
    for (const [child, state] of descendants)
      setProp(node, child, state.value, true);
  }

  function setValue(owner: object, key: string, value: unknown, name: string) {
    const target: unknown = Reflect.get(owner, key);
    if (isMathValue(target)) setMathValue(target, value, name);
    else if (target instanceof Layers) setLayers(target, value, name);
    else if (!Reflect.set(owner, key, value))
      throw new TypeError(`Three.js prop is not writable: ${name}`);

    // Cameras cache their projection; Threlte and TresJS refresh it the same way.
    if (
      projectionProps.has(key) &&
      "updateProjectionMatrix" in owner &&
      typeof owner.updateProjectionMatrix === "function"
    )
      owner.updateProjectionMatrix();
  }

  return {
    createElement(tag) {
      const create = Object.hasOwn(catalogue, tag) ? catalogue[tag] : undefined;
      if (!create) throw new TypeError(`Unknown Three.js element: <${tag}>`);
      const node = create();
      if (!(node instanceof Object3D))
        throw new TypeError(
          `Three.js element <${tag}> must create an Object3D`,
        );
      return node;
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
          if (
            !(node instanceof Mesh) &&
            !(node instanceof Line) &&
            !(node instanceof Points)
          )
            throw new TypeError(
              `Three.js prop "${name}" is only valid on a mesh, line, or points`,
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

export {
  createThreeCanvas,
  disposeThreeResources,
  type ThreeCanvasApplication,
  type ThreeCanvasOptions,
  type ThreeCanvasRenderer,
  type ThreePointerEvent,
} from "./application.js";
