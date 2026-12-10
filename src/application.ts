import {
  type Camera,
  Euler,
  type EulerOrder,
  type Intersection,
  InstancedMesh,
  Matrix4,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  type Scene,
  Vector2,
  Vector3,
} from "three";

interface ThreeRenderer {
  init?(): Promise<unknown>;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setAnimationLoop(
    callback: ((time: number, frame?: XRFrame) => void) | null,
  ): void | Promise<void>;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
}

export interface ThreeCanvasRenderer extends ThreeRenderer {
  readonly domElement: HTMLCanvasElement;
}

export interface ThreeOffscreenRenderer extends ThreeRenderer {
  readonly domElement: HTMLCanvasElement | OffscreenCanvas;
}

export interface ThreePointerEvent {
  readonly nativeEvent: PointerEvent;
  readonly intersections: readonly Intersection[];
}

export type ThreeCanvasControls = {
  update?(delta?: number): void;
  dispose?(): void;
} & (
  | {
      addEventListener(type: "change", listener: () => void): void;
      removeEventListener(type: "change", listener: () => void): void;
    }
  | {
      addEventListener?: never;
      removeEventListener?: never;
    }
);

export interface ThreeCanvasAccessibility {
  label?: string;
  description?: string;
  role?: string;
  tabIndex?: number;
}

export interface ThreeCanvasOptions {
  container: HTMLElement;
  renderer: ThreeCanvasRenderer;
  scene: Scene;
  camera: Camera;
  maxPixelRatio?: number;
  renderMode?: "always" | "demand";
  onFrame?: (frame: { time: number; delta: number; elapsed: number }) => void;
  onPointer?: (event: ThreePointerEvent) => void;
  pointerMoveMode?: "immediate" | "frame";
  onKeyDown?: (event: KeyboardEvent) => void;
  controls?: Iterable<ThreeCanvasControls>;
  disposeControls?: boolean;
  accessibility?: ThreeCanvasAccessibility;
  resources?: Iterable<{ dispose(): void }>;
  disposeRenderer?: boolean;
}

export interface ThreeCanvasApplication {
  invalidate(): void;
  dispose(): Promise<void>;
}

export interface ThreeOffscreenOptions {
  canvas: OffscreenCanvas;
  renderer: ThreeOffscreenRenderer;
  scene: Scene;
  camera: Camera;
  width: number;
  height: number;
  pixelRatio?: number;
  renderMode?: "always" | "demand";
  onFrame?: (frame: { time: number; delta: number; elapsed: number }) => void;
  resources?: Iterable<{ dispose(): void }>;
  disposeRenderer?: boolean;
}

export interface ThreeOffscreenApplication {
  resize(width: number, height: number, pixelRatio?: number): void;
  invalidate(): void;
  dispose(): Promise<void>;
}

export type ThreeLoader<Asset> = {
  loadAsync(
    url: string,
    onProgress?: (event: ProgressEvent) => void,
  ): Promise<Asset>;
};

export interface LoadThreeAssetOptions<Asset> {
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
  disposeOnAbort?: (asset: Asset) => void;
}

export async function loadThreeAsset<Asset>(
  loader: ThreeLoader<Asset>,
  url: string,
  options: LoadThreeAssetOptions<Asset> = {},
): Promise<Asset> {
  const { signal, onProgress, disposeOnAbort } = options;
  if (signal?.aborted) throw signal.reason;
  if (!signal) return loader.loadAsync(url, onProgress);

  return new Promise<Asset>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    let loading: Promise<Asset>;
    try {
      loading = loader.loadAsync(url, onProgress);
    } catch (error) {
      signal.removeEventListener("abort", abort);
      reject(error);
      return;
    }

    loading.then(
      async (asset) => {
        signal.removeEventListener("abort", abort);
        if (!signal.aborted) {
          resolve(asset);
          return;
        }
        try {
          await disposeOnAbort?.(asset);
        } catch (error) {
          console.error("Three.js load cancellation cleanup failed", error);
        }
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

export type ThreeInstanceTransform = {
  position?: Vector3 | readonly [number, number, number];
  rotation?: Euler | readonly [number, number, number, EulerOrder?];
  scale?: Vector3 | readonly [number, number, number] | number;
};

export function setThreeInstanceTransform(
  mesh: InstancedMesh,
  index: number,
  transform: ThreeInstanceTransform,
): void {
  if (!Number.isInteger(index) || index < 0 || index >= mesh.count)
    throw new RangeError(
      "Instance index must be within the InstancedMesh count",
    );

  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  const matrix = new Matrix4();
  mesh.getMatrixAt(index, matrix);
  matrix.decompose(position, rotation, scale);

  if (transform.position instanceof Vector3) position.copy(transform.position);
  else if (transform.position !== undefined) {
    if (
      !Array.isArray(transform.position) ||
      transform.position.length !== 3 ||
      !transform.position.every((value) => typeof value === "number")
    )
      throw new TypeError(
        "instance position must be a Vector3 or a 3-number tuple",
      );
    position.fromArray(transform.position);
  }
  if (transform.rotation instanceof Euler)
    rotation.setFromEuler(transform.rotation);
  else if (transform.rotation !== undefined) {
    if (
      !Array.isArray(transform.rotation) ||
      (transform.rotation.length !== 3 && transform.rotation.length !== 4) ||
      !transform.rotation
        .slice(0, 3)
        .every((value) => typeof value === "number") ||
      (transform.rotation[3] !== undefined &&
        !["XYZ", "YZX", "ZXY", "XZY", "YXZ", "ZYX"].includes(
          transform.rotation[3],
        ))
    )
      throw new TypeError(
        "instance rotation must be an Euler or a 3/4-number tuple",
      );
    const [x, y, z, order] = transform.rotation;
    rotation.setFromEuler(new Euler(x, y, z, order));
  }
  if (transform.scale instanceof Vector3) scale.copy(transform.scale);
  else if (typeof transform.scale === "number")
    scale.setScalar(transform.scale);
  else if (transform.scale !== undefined) {
    if (
      !Array.isArray(transform.scale) ||
      transform.scale.length !== 3 ||
      !transform.scale.every((value) => typeof value === "number")
    )
      throw new TypeError(
        "instance scale must be a Vector3, number, or 3-number tuple",
      );
    scale.fromArray(transform.scale);
  }

  matrix.compose(position, rotation, scale);
  mesh.setMatrixAt(index, matrix);
  mesh.instanceMatrix.needsUpdate = true;
}

export async function createThreeCanvas(
  options: ThreeCanvasOptions,
): Promise<ThreeCanvasApplication> {
  const { container, renderer, scene, camera } = options;
  const maxPixelRatio = options.maxPixelRatio ?? 2;
  const renderMode = options.renderMode ?? "always";
  const pointerMoveMode = options.pointerMoveMode ?? "immediate";
  if (!Number.isFinite(maxPixelRatio) || maxPixelRatio <= 0)
    throw new TypeError("maxPixelRatio must be a positive finite number");
  if (renderMode !== "always" && renderMode !== "demand")
    throw new TypeError('renderMode must be "always" or "demand"');
  if (pointerMoveMode !== "immediate" && pointerMoveMode !== "frame")
    throw new TypeError('pointerMoveMode must be "immediate" or "frame"');
  if (
    pointerMoveMode === "frame" &&
    options.onPointer &&
    typeof requestAnimationFrame !== "function"
  )
    throw new TypeError(
      "Frame-coalesced pointer moves require requestAnimationFrame",
    );

  const controls = [...new Set(options.controls ?? [])];
  await renderer.init?.();
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  let resizeObserver: ResizeObserver | undefined;
  let resolutionQuery: MediaQueryList | undefined;
  let observedDevicePixelRatio: number | undefined;
  let disposePromise: Promise<void> | undefined;
  let animationFrame: number | undefined;
  let pointerMoveFrame: number | undefined;
  let pendingPointerMove: PointerEvent | undefined;
  let originalAttributes: Map<string, string | null> | undefined;
  let previousWidth: number | undefined;
  let previousHeight: number | undefined;
  let previousPixelRatio: number | undefined;
  const pointer = new Vector2();
  const raycaster = new Raycaster();
  const controlChangeHandlers = new Map<ThreeCanvasControls, () => void>();
  const pointerEvents = [
    "pointerdown",
    "pointerup",
    "pointermove",
    "pointercancel",
    "click",
  ] as const;
  const pointerHandlers = new Map<
    (typeof pointerEvents)[number],
    (event: PointerEvent) => void
  >();

  let previousTime: number | undefined;
  let elapsed = 0;
  const renderFrame = (time: number) => {
    if (disposePromise) return;
    const delta =
      previousTime === undefined
        ? 0
        : Math.max(0, (time - previousTime) / 1000);
    previousTime = time;
    elapsed += delta;
    for (const control of controls) control.update?.(delta);
    options.onFrame?.({ time, delta, elapsed });
    renderer.render(scene, camera);
  };
  const invalidate = () => {
    if (
      renderMode !== "demand" ||
      animationFrame !== undefined ||
      disposePromise
    )
      return;
    if (typeof requestAnimationFrame !== "function")
      throw new TypeError("Demand rendering requires requestAnimationFrame");
    animationFrame = requestAnimationFrame((time) => {
      animationFrame = undefined;
      renderFrame(time);
    });
  };
  const keyHandler = options.onKeyDown
    ? (event: KeyboardEvent) => {
        options.onKeyDown?.(event);
        invalidate();
      }
    : undefined;

  const resize = () => {
    if (disposePromise) return;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const rawPixelRatio = globalThis.devicePixelRatio;
    const devicePixelRatio =
      Number.isFinite(rawPixelRatio) && rawPixelRatio > 0 ? rawPixelRatio : 1;
    if (
      devicePixelRatio !== observedDevicePixelRatio &&
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      // Watch the uncapped DPR so each change can rearm the resolution query.
      resolutionQuery?.removeEventListener("change", resize);
      resolutionQuery = window.matchMedia(
        `(resolution: ${devicePixelRatio}dppx)`,
      );
      resolutionQuery.addEventListener("change", resize);
      observedDevicePixelRatio = devicePixelRatio;
    }
    const pixelRatio = Math.min(devicePixelRatio, maxPixelRatio);
    const sizeChanged = width !== previousWidth || height !== previousHeight;
    const pixelRatioChanged = pixelRatio !== previousPixelRatio;
    if (!sizeChanged && !pixelRatioChanged) return;
    if (pixelRatioChanged) renderer.setPixelRatio(pixelRatio);
    if (sizeChanged) renderer.setSize(width, height, true);
    previousWidth = width;
    previousHeight = height;
    previousPixelRatio = pixelRatio;
    if (camera instanceof PerspectiveCamera) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    invalidate();
  };

  const dispatchPointer = (nativeEvent: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    pointer.set(
      ((nativeEvent.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((nativeEvent.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    raycaster.layers.mask = camera.layers.mask;
    raycaster.setFromCamera(pointer, camera);
    options.onPointer?.({
      nativeEvent,
      intersections: raycaster.intersectObjects(scene.children, true),
    });
    invalidate();
  };
  const flushPointerMove = () => {
    if (pointerMoveFrame !== undefined) {
      cancelAnimationFrame(pointerMoveFrame);
      pointerMoveFrame = undefined;
    }
    const event = pendingPointerMove;
    pendingPointerMove = undefined;
    if (event) dispatchPointer(event);
  };

  const detach = () => {
    const errors: unknown[] = [];
    const attempt = (action: () => void) => {
      try {
        action();
      } catch (error) {
        errors.push(error);
      }
    };
    if (resizeObserver) attempt(() => resizeObserver?.disconnect());
    if (resolutionQuery)
      attempt(() => resolutionQuery?.removeEventListener("change", resize));
    if (typeof window !== "undefined")
      attempt(() => window.removeEventListener("resize", resize));
    for (const [type, handler] of pointerHandlers)
      attempt(() => canvas.removeEventListener(type, handler));
    if (keyHandler)
      attempt(() => canvas.removeEventListener("keydown", keyHandler));
    for (const [control, handler] of controlChangeHandlers)
      attempt(() => control.removeEventListener?.("change", handler));
    if (animationFrame !== undefined) {
      attempt(() => cancelAnimationFrame(animationFrame!));
      animationFrame = undefined;
    }
    if (pointerMoveFrame !== undefined) {
      attempt(() => cancelAnimationFrame(pointerMoveFrame!));
      pointerMoveFrame = undefined;
    }
    pendingPointerMove = undefined;
    for (const [name, value] of originalAttributes ?? []) {
      if (value === null) attempt(() => canvas.removeAttribute(name));
      else attempt(() => canvas.setAttribute(name, value));
    }
    if (canvas.parentElement === container)
      attempt(() => container.removeChild(canvas));
    if (errors.length > 0)
      throw new AggregateError(errors, "Three.js canvas detach failed");
  };

  try {
    originalAttributes = new Map(
      ["aria-label", "aria-description", "role", "tabindex"].map((name) => [
        name,
        canvas.getAttribute(name),
      ]),
    );
    resize();
    const accessibility = options.accessibility;
    if (accessibility?.label !== undefined)
      canvas.setAttribute("aria-label", accessibility.label);
    if (accessibility?.description !== undefined)
      canvas.setAttribute("aria-description", accessibility.description);
    if (accessibility?.role !== undefined)
      canvas.setAttribute("role", accessibility.role);
    if (accessibility?.tabIndex !== undefined)
      canvas.setAttribute("tabindex", String(accessibility.tabIndex));

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    }
    if (typeof window !== "undefined")
      window.addEventListener("resize", resize);

    if (options.onPointer) {
      for (const type of pointerEvents) {
        const handler = (nativeEvent: PointerEvent) => {
          if (type === "pointermove" && pointerMoveMode === "frame") {
            pendingPointerMove = nativeEvent;
            if (pointerMoveFrame === undefined)
              pointerMoveFrame = requestAnimationFrame(() => {
                pointerMoveFrame = undefined;
                flushPointerMove();
              });
            return;
          }
          if (type !== "pointermove") flushPointerMove();
          dispatchPointer(nativeEvent);
        };
        pointerHandlers.set(type, handler);
        canvas.addEventListener(type, handler);
      }
    }
    if (keyHandler) canvas.addEventListener("keydown", keyHandler);

    for (const control of controls) {
      const handler = () => invalidate();
      controlChangeHandlers.set(control, handler);
      control.addEventListener?.("change", handler);
    }
    if (renderMode === "always")
      await renderer.setAnimationLoop((time) => renderFrame(time));
    else invalidate();
  } catch (error) {
    const errors = [error];
    try {
      detach();
    } catch (detachError) {
      errors.push(detachError);
    }
    if (renderMode === "always") {
      try {
        await renderer.setAnimationLoop(null);
      } catch (stopError) {
        errors.push(stopError);
      }
    }
    if (errors.length === 1) throw error;
    throw new AggregateError(errors, "Three.js canvas setup failed");
  }

  return {
    invalidate,
    dispose() {
      disposePromise ??= Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        if (renderMode === "always") {
          try {
            await renderer.setAnimationLoop(null);
          } catch (error) {
            errors.push(error);
          }
        }
        try {
          detach();
        } catch (error) {
          errors.push(error);
        }
        try {
          disposeThreeResources(options.resources ?? []);
        } catch (error) {
          errors.push(error);
        }
        if (options.disposeRenderer) {
          try {
            renderer.dispose();
          } catch (error) {
            errors.push(error);
          }
        }
        if (options.disposeControls) {
          for (const control of controls) {
            try {
              control.dispose?.();
            } catch (error) {
              errors.push(error);
            }
          }
        }
        if (errors.length > 0)
          throw new AggregateError(errors, "Three.js canvas cleanup failed");
      });
      return disposePromise;
    },
  };
}

export async function createThreeOffscreen(
  options: ThreeOffscreenOptions,
): Promise<ThreeOffscreenApplication> {
  const { canvas, renderer, scene, camera } = options;
  const renderMode = options.renderMode ?? "always";
  if (renderer.domElement !== canvas)
    throw new TypeError(
      "renderer must be bound to the supplied OffscreenCanvas",
    );
  if (renderMode !== "always" && renderMode !== "demand")
    throw new TypeError('renderMode must be "always" or "demand"');

  const validateSize = (width: number, height: number, pixelRatio: number) => {
    if (!Number.isFinite(width) || width <= 0)
      throw new TypeError("width must be a positive finite number");
    if (!Number.isFinite(height) || height <= 0)
      throw new TypeError("height must be a positive finite number");
    if (!Number.isFinite(pixelRatio) || pixelRatio <= 0)
      throw new TypeError("pixelRatio must be a positive finite number");
  };
  let pixelRatio: number | undefined;
  let previousWidth: number | undefined;
  let previousHeight: number | undefined;
  validateSize(options.width, options.height, options.pixelRatio ?? 1);

  await renderer.init?.();
  let disposePromise: Promise<void> | undefined;
  let animationFrame: number | undefined;
  let previousTime: number | undefined;
  let elapsed = 0;

  const renderFrame = (time: number) => {
    if (disposePromise) return;
    const delta =
      previousTime === undefined
        ? 0
        : Math.max(0, (time - previousTime) / 1000);
    previousTime = time;
    elapsed += delta;
    options.onFrame?.({ time, delta, elapsed });
    renderer.render(scene, camera);
  };
  const invalidate = () => {
    if (
      renderMode !== "demand" ||
      animationFrame !== undefined ||
      disposePromise
    )
      return;
    if (typeof requestAnimationFrame !== "function")
      throw new TypeError("Demand rendering requires requestAnimationFrame");
    animationFrame = requestAnimationFrame((time) => {
      animationFrame = undefined;
      renderFrame(time);
    });
  };
  const resize = (
    width: number,
    height: number,
    nextPixelRatio = pixelRatio ?? 1,
  ) => {
    if (disposePromise) return;
    validateSize(width, height, nextPixelRatio);
    const sizeChanged = width !== previousWidth || height !== previousHeight;
    const pixelRatioChanged = nextPixelRatio !== pixelRatio;
    if (!sizeChanged && !pixelRatioChanged) return;
    if (pixelRatioChanged) renderer.setPixelRatio(nextPixelRatio);
    if (sizeChanged) renderer.setSize(width, height, false);
    previousWidth = width;
    previousHeight = height;
    pixelRatio = nextPixelRatio;
    if (camera instanceof PerspectiveCamera) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    invalidate();
  };

  try {
    resize(options.width, options.height, options.pixelRatio ?? 1);
    if (renderMode === "always")
      await renderer.setAnimationLoop((time) => renderFrame(time));
    else invalidate();
  } catch (error) {
    const errors = [error];
    if (animationFrame !== undefined) {
      try {
        cancelAnimationFrame(animationFrame);
      } catch (cancelError) {
        errors.push(cancelError);
      }
      animationFrame = undefined;
    }
    if (renderMode === "always") {
      try {
        await renderer.setAnimationLoop(null);
      } catch (stopError) {
        errors.push(stopError);
      }
    }
    if (errors.length === 1) throw error;
    throw new AggregateError(errors, "Three.js offscreen setup failed");
  }

  return {
    resize,
    invalidate,
    dispose() {
      disposePromise ??= Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        if (renderMode === "always") {
          try {
            await renderer.setAnimationLoop(null);
          } catch (error) {
            errors.push(error);
          }
        } else if (animationFrame !== undefined) {
          try {
            cancelAnimationFrame(animationFrame);
          } catch (error) {
            errors.push(error);
          }
          animationFrame = undefined;
        }
        try {
          disposeThreeResources(options.resources ?? []);
        } catch (error) {
          errors.push(error);
        }
        if (options.disposeRenderer) {
          try {
            renderer.dispose();
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length > 0)
          throw new AggregateError(errors, "Three.js offscreen cleanup failed");
      });
      return disposePromise;
    },
  };
}

export function disposeThreeResources(
  resources: Iterable<{ dispose(): void }>,
): void {
  const disposed = new Set<object>();
  const errors: unknown[] = [];
  for (const resource of resources) {
    if (disposed.has(resource)) continue;
    disposed.add(resource);
    try {
      resource.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0)
    throw new AggregateError(errors, "Three.js resource disposal failed");
}
