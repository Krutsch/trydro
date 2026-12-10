import {
  createRenderer,
  type RendererBinding,
  type RendererChild,
  type RendererHost,
} from "hydro-js/renderer";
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
  type MeshBasicMaterial,
  Object3D,
  Points,
  Quaternion,
  Vector2,
  Vector3,
  Vector4,
} from "three";

export type Catalogue = Readonly<
  Record<string, () => Object3D | BufferGeometry | Material>
>;
type Vector = readonly [number, number, number] | Vector3;
type Rotation = readonly [number, number, number, EulerOrder?] | Euler;
export interface Transform {
  position?: Vector;
  rotation?: Rotation;
  scale?: Vector | number;
}

type ResourceNode = BufferGeometry | Material;
type AttachableNode = Object3D | ResourceNode;
type ValueSnapshot = { value: unknown } | Attachment;
type Attachment = {
  node: ResourceNode;
  parent: Object3D;
  path: string;
  owner: object;
  key: string;
  value: unknown;
  previous: ValueSnapshot;
};
type ObjectHost = RendererHost<Object3D, AttachableNode, never, Object3D>;
type HydroThreeRenderer = ReturnType<
  typeof createRenderer<Object3D, AttachableNode, never, Object3D>
>;
type BuiltinCatalogue = {
  object3d: () => Object3D;
  group: () => Group;
  mesh: () => Mesh;
};

type MathPropInput<Value> = Value extends Color
  ? Color | string | number | readonly [number, number, number]
  : Value extends Euler
    ? Euler | readonly [number, number, number, EulerOrder?]
    : Value extends Vector2
      ? Vector2 | readonly [number, number] | number
      : Value extends Vector3
        ? Vector3 | readonly [number, number, number] | number
        : Value extends Vector4
          ? Vector4 | readonly [number, number, number, number] | number
          : Value extends Quaternion
            ? Quaternion | readonly [number, number, number, number]
            : Value extends Matrix3
              ? Matrix3 | readonly number[]
              : Value extends Matrix4
                ? Matrix4 | readonly number[]
                : Value extends Layers
                  ? Layers | number
                  : Value;

type NonMethodKeys<Value> = {
  [Key in keyof Value]-?: Value[Key] extends (...args: never[]) => unknown
    ? never
    : Key;
}[keyof Value];

type TextKey<Key extends string | number> = `${Key}`;
type PathKey<Value, Key extends string> = Key extends keyof Value
  ? Key
  : Key extends `${infer Index extends number}`
    ? Index extends keyof Value
      ? Index
      : never
    : never;

type NestedPaths<
  Value,
  Depth extends readonly unknown[] = [],
> = Depth["length"] extends 3
  ? never
  : Value extends object
    ? {
        [Key in keyof Value & (string | number)]: Value[Key] extends (
          ...args: never[]
        ) => unknown
          ? never
          : Key extends "constructor"
            ? never
            : Value[Key] extends object
              ? | TextKey<Key>
                | `${TextKey<Key>}.${NestedPaths<
                    NonNullable<Value[Key]>,
                    [...Depth, unknown]
                  > &
                    string}`
              : TextKey<Key>;
      }[keyof Value & (string | number)]
    : never;

type PathValue<Value, Path extends string> = Value extends unknown
  ? Path extends `${infer Key}.${infer Rest}`
    ? PathKey<Value, Key> extends infer Property
      ? Property extends keyof Value
        ? PathValue<NonNullable<Value[Property]>, Rest>
        : never
      : never
    : PathKey<Value, Path> extends infer Property
      ? Property extends keyof Value
        ? Value[Property]
        : never
      : never
  : never;

type BindableProp<Value> = Value | RendererBinding<Value | undefined>;

export type ThreeProps<Value> = Partial<{
  [Key in NonMethodKeys<Value>]: BindableProp<MathPropInput<Value[Key]>>;
}> &
  Partial<{
    [Path in NestedPaths<Value>]: BindableProp<
      MathPropInput<PathValue<Value, Path & string>>
    >;
  }> &
  (Value extends Object3D
    ? { transform?: BindableProp<Transform> }
    : { attach?: string | undefined });

type BuiltinMeshProps = Omit<
  ThreeProps<Mesh<BufferGeometry, MeshBasicMaterial | MeshBasicMaterial[]>>,
  "material"
> & { material?: BindableProp<Mesh["material"]> };

type CatalogueValue<
  C extends Catalogue,
  Tag extends string,
> = Tag extends keyof C
  ? ReturnType<C[Tag]>
  : Tag extends keyof BuiltinCatalogue
    ? ReturnType<BuiltinCatalogue[Tag]>
    : never;

type ThreeTag<C extends Catalogue> =
  (keyof C & string) | (keyof BuiltinCatalogue & string);
type ThreeTagProps<C extends Catalogue, Tag extends ThreeTag<C>> =
  Tag extends Exclude<"mesh", keyof C>
    ? BuiltinMeshProps
    : ThreeProps<CatalogueValue<C, Tag>>;
type TypedThreeRenderer<C extends Catalogue> = Omit<HydroThreeRenderer, "h"> & {
  h<Tag extends ThreeTag<C>>(
    tag: Tag,
    props?: ThreeTagProps<C, Tag> | null,
    ...children: RendererChild<AttachableNode>[]
  ): CatalogueValue<C, Tag>;
};
export type ThreeRenderer<C extends Catalogue = Catalogue> =
  TypedThreeRenderer<C>;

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
    AttachableNode,
    Map<string, { value: unknown; snapshots: Map<object, ValueSnapshot> }>
  >();
  const attachmentProps = new WeakMap<ResourceNode, string>();
  const attachedPaths = new WeakMap<ResourceNode, Attachment>();
  const attachmentSlots = new WeakMap<object, Map<string, Attachment[]>>();

  function resolveOwner(
    node: AttachableNode,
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

  function findAttachment(owner: object, key: string, value: unknown) {
    return attachmentSlots
      .get(owner)
      ?.get(key)
      ?.findLast((attachment) => attachment.value === value);
  }

  function captureValue(
    owner: object,
    key: string,
    value: unknown,
  ): ValueSnapshot {
    return (
      findAttachment(owner, key, value) ?? {
        value: isMathValue(value)
          ? value.clone()
          : value instanceof Layers
            ? value.mask
            : value,
      }
    );
  }

  function restoreSnapshot(
    owner: object,
    key: string,
    snapshot: ValueSnapshot,
    write: (value: unknown) => void,
  ) {
    // A later write may have saved an attachment that has since unmounted.
    while ("node" in snapshot && attachedPaths.get(snapshot.node) !== snapshot)
      snapshot = snapshot.previous;
    if ("node" in snapshot) {
      write(snapshot.node);
      snapshot.value = Reflect.get(owner, key);
    } else write(snapshot.value);
  }

  function setProp(
    node: AttachableNode,
    name: string,
    next: unknown,
    replay = false,
    rollback?: (() => void)[],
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
      for (const [owner, snapshot] of state.snapshots)
        restoreSnapshot(owner, key, snapshot, (value) =>
          setValue(owner, key, value, name, Reflect.get(owner, key)),
        );
      props?.delete(name);
    } else {
      const owner = resolveOwner(node, path, name, state !== undefined);
      if (!owner) {
        if (state) state.value = next;
        return;
      }

      const snapshots = state?.snapshots ?? new Map<object, ValueSnapshot>();
      const target: unknown = Reflect.get(owner, key);
      const firstWrite = !snapshots.has(owner);
      const before =
        firstWrite || rollback ? captureValue(owner, key, target) : undefined;
      if (rollback && before) {
        rollback.push(() => {
          if (
            isMathValue(target) ||
            target instanceof Layers ||
            !Object.is(Reflect.get(owner, key), target)
          )
            restoreSnapshot(owner, key, before, (value) =>
              setValue(owner, key, value, name, target),
            );
        });
      }
      setValue(owner, key, next, name, target);
      if (firstWrite && before) {
        snapshots.set(owner, before);
        rollback?.push(() => {
          snapshots.delete(owner);
        });
      }
      if (!props) {
        props = new Map();
        propsByNode.set(node, props);
      }
      props.set(name, { value: next, snapshots });
    }

    if (!replay) replayNestedProps(node, name);
  }

  function replayNestedProps(
    node: AttachableNode,
    name: string,
    rollback?: (() => void)[],
  ) {
    const props = propsByNode.get(node);
    if (!props) return;
    const prefix = `${name}.`;
    const descendants = [...props]
      .filter(([child]) => child.startsWith(prefix))
      .sort(([first], [second]) => first.length - second.length);
    for (const [child, state] of descendants)
      setProp(node, child, state.value, true, rollback);
  }

  function setValue(
    owner: object,
    key: string,
    value: unknown,
    name: string,
    target: unknown,
  ) {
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

  function resolveAttachment(parent: Object3D, path: string) {
    const parts = path.split(".");
    if (
      parts.length === 0 ||
      parts.some((part) =>
        ["", "__proto__", "prototype", "constructor"].includes(part),
      )
    )
      throw new TypeError(`Invalid Three.js attachment path: ${path}`);
    const owner = resolveOwner(parent, parts, path, false)!;
    return { owner, key: parts.at(-1)! };
  }

  function writeAttachment(
    owner: object,
    key: string,
    value: unknown,
    path: string,
  ) {
    if (!Reflect.set(owner, key, value))
      throw new TypeError(`Three.js attachment is not writable: ${path}`);
  }

  function attach(parent: Object3D, node: ResourceNode) {
    if (attachedPaths.has(node))
      throw new TypeError("A resource node can only be attached once");
    const path = attachmentProps.get(node);
    if (!path)
      throw new TypeError(
        "A BufferGeometry or Material child requires an attach prop",
      );
    if (
      (node instanceof BufferGeometry && path !== "geometry") ||
      (node instanceof Material &&
        path !== "material" &&
        !path.startsWith("material."))
    )
      throw new TypeError(
        "BufferGeometry children attach to geometry and Material children attach to material",
      );

    const { owner, key } = resolveAttachment(parent, path);
    if (!(key in owner))
      throw new TypeError(`Unknown Three.js attachment path: ${path}`);
    const value = Reflect.get(owner, key);
    if (
      (node instanceof BufferGeometry &&
        value !== null &&
        !(value instanceof BufferGeometry)) ||
      (node instanceof Material &&
        path === "material" &&
        value !== null &&
        !(value instanceof Material) &&
        !Array.isArray(value)) ||
      (node instanceof Material &&
        path !== "material" &&
        value !== null &&
        !(value instanceof Material))
    )
      throw new TypeError(`Incompatible Three.js attachment target: ${path}`);

    const previous = captureValue(owner, key, value);
    const rollback: (() => void)[] = [];
    if (path === "geometry" && isGeometryConsumer(parent)) {
      const { morphTargetInfluences, morphTargetDictionary } = parent;
      rollback.push(
        () => {
          parent.morphTargetInfluences = morphTargetInfluences;
        },
        () => {
          parent.morphTargetDictionary = morphTargetDictionary;
        },
      );
    }
    writeAttachment(owner, key, node, path);
    rollback.push(() =>
      restoreSnapshot(owner, key, previous, (resource) =>
        writeAttachment(owner, key, resource, path),
      ),
    );
    let installed: unknown;
    try {
      installed = Reflect.get(owner, key);
      refreshAttachment(parent, path, rollback);
    } catch (error) {
      const errors = [error];
      for (const undo of rollback.reverse()) {
        try {
          undo();
        } catch (rollbackError) {
          errors.push(rollbackError);
        }
      }
      if (errors.length === 1) throw error;
      throw new AggregateError(
        errors,
        `Three.js attachment rollback failed: ${path}`,
      );
    }

    let slots = attachmentSlots.get(owner);
    if (!slots) {
      slots = new Map();
      attachmentSlots.set(owner, slots);
    }
    let entries = slots.get(key);
    if (!entries) {
      entries = [];
      slots.set(key, entries);
    }
    const attachment = {
      node,
      parent,
      path,
      owner,
      key,
      value: installed,
      previous,
    };
    entries.push(attachment);
    attachedPaths.set(node, attachment);
  }

  function refreshAttachment(
    parent: Object3D,
    path: string,
    rollback?: (() => void)[],
  ) {
    replayNestedProps(parent, path, rollback);
    if (path === "geometry" && isGeometryConsumer(parent))
      updateMorphTargets(parent);
  }

  function isGeometryConsumer(node: Object3D): node is Mesh | Line | Points {
    return (
      node instanceof Mesh || node instanceof Line || node instanceof Points
    );
  }

  function updateMorphTargets(node: Mesh | Line | Points) {
    node.morphTargetInfluences = undefined;
    node.morphTargetDictionary = undefined;
    node.updateMorphTargets();
  }

  function detach(parent: Object3D, node: ResourceNode) {
    const attachment = attachedPaths.get(node);
    if (!attachment || attachment.parent !== parent) return;
    const { path, owner, key, previous } = attachment;
    const slots = attachmentSlots.get(owner);
    const entries = slots?.get(key);
    const index = entries?.indexOf(attachment) ?? -1;
    if (!slots || !entries || index < 0)
      throw new Error(`Missing Three.js attachment state: ${path}`);
    const restore =
      findAttachment(owner, key, Reflect.get(owner, key)) === attachment;
    if (restore)
      restoreSnapshot(owner, key, previous, (resource) =>
        writeAttachment(owner, key, resource, path),
      );
    entries.splice(index, 1);
    attachedPaths.delete(node);
    if (entries.length === 0) {
      slots.delete(key);
      if (slots.size === 0) attachmentSlots.delete(owner);
    }
    if (restore && resolveOwner(parent, path.split("."), path, true) === owner)
      refreshAttachment(parent, path);
  }

  return {
    createElement(tag) {
      const create = Object.hasOwn(catalogue, tag) ? catalogue[tag] : undefined;
      if (!create) throw new TypeError(`Unknown Three.js element: <${tag}>`);
      const node = create();
      if (
        !(node instanceof Object3D) &&
        !(node instanceof BufferGeometry) &&
        !(node instanceof Material)
      )
        throw new TypeError(
          `Three.js element <${tag}> must create an Object3D, BufferGeometry, or Material`,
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
      if (!(parent instanceof Object3D))
        throw new TypeError(
          "Only Object3D instances can contain Three.js elements",
        );
      if (!(node instanceof Object3D)) {
        if (
          before &&
          (!(before instanceof Object3D) || before.parent !== parent)
        )
          throw new TypeError("The insertion anchor must belong to the parent");
        attach(parent, node);
        return;
      }
      if (before && (!(before instanceof Object3D) || before.parent !== parent))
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
      if (!(parent instanceof Object3D))
        throw new TypeError(
          "Only Object3D instances can contain Three.js elements",
        );
      if (node instanceof Object3D) parent.remove(node);
      else detach(parent, node);
    },
    setText() {
      throw new TypeError("Three.js scenes cannot contain text");
    },
    patchProp(node, name, _previous, next) {
      if (name === "attach") {
        if (node instanceof Object3D)
          throw new TypeError(
            "The attach prop is only valid on resource nodes",
          );
        if (
          attachedPaths.has(node) &&
          next !== undefined &&
          next !== attachmentProps.get(node)
        )
          throw new TypeError(
            "An attached resource cannot change its attachment path",
          );
        if (next === undefined) attachmentProps.delete(node);
        else if (typeof next === "string") attachmentProps.set(node, next);
        else throw new TypeError("attach must be a property path string");
        return;
      }
      switch (name) {
        case "transform": {
          if (!(node instanceof Object3D))
            throw new TypeError("transform is only valid on Object3D elements");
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
          if (!(node instanceof Object3D))
            throw new TypeError("position is only valid on Object3D elements");
          setVector(node.position, next as Vector | undefined);
          return;
        case "rotation":
          if (!(node instanceof Object3D))
            throw new TypeError("rotation is only valid on Object3D elements");
          setRotation(node.rotation, next as Rotation | undefined);
          return;
        case "scale":
          if (!(node instanceof Object3D))
            throw new TypeError("scale is only valid on Object3D elements");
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
            updateMorphTargets(node);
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

export function createThreeRenderer<const C extends Catalogue = {}>(
  extra?: C,
): ThreeRenderer<C> {
  return createRenderer(createThreeHost(extra)) as ThreeRenderer<C>;
}

export {
  createThreeCanvas,
  createThreeOffscreen,
  disposeThreeResources,
  loadThreeAsset,
  setThreeInstanceTransform,
  type LoadThreeAssetOptions,
  type ThreeCanvasAccessibility,
  type ThreeCanvasApplication,
  type ThreeCanvasControls,
  type ThreeCanvasOptions,
  type ThreeCanvasRenderer,
  type ThreeOffscreenApplication,
  type ThreeOffscreenOptions,
  type ThreeOffscreenRenderer,
  type ThreeInstanceTransform,
  type ThreeLoader,
  type ThreePointerEvent,
} from "./application.js";
