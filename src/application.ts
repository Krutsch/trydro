import {
  type Camera,
  type Intersection,
  PerspectiveCamera,
  Raycaster,
  type Scene,
  Vector2,
} from "three";

export interface ThreeCanvasRenderer {
  readonly domElement: HTMLCanvasElement;
  init?(): Promise<unknown>;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setAnimationLoop(
    callback: ((time: number, frame?: XRFrame) => void) | null,
  ): void | Promise<void>;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
}

export interface ThreePointerEvent {
  readonly nativeEvent: PointerEvent;
  readonly intersections: readonly Intersection[];
}

export interface ThreeCanvasOptions {
  container: HTMLElement;
  renderer: ThreeCanvasRenderer;
  scene: Scene;
  camera: Camera;
  maxPixelRatio?: number;
  onFrame?: (frame: { time: number; delta: number; elapsed: number }) => void;
  onPointer?: (event: ThreePointerEvent) => void;
  resources?: Iterable<{ dispose(): void }>;
  disposeRenderer?: boolean;
}

export interface ThreeCanvasApplication {
  dispose(): Promise<void>;
}

export async function createThreeCanvas(
  options: ThreeCanvasOptions,
): Promise<ThreeCanvasApplication> {
  const { container, renderer, scene, camera } = options;
  const maxPixelRatio = options.maxPixelRatio ?? 2;
  if (!Number.isFinite(maxPixelRatio) || maxPixelRatio <= 0)
    throw new TypeError("maxPixelRatio must be a positive finite number");

  await renderer.init?.();
  const canvas = renderer.domElement;
  container.appendChild(canvas);

  let resizeObserver: ResizeObserver | undefined;
  let disposePromise: Promise<void> | undefined;
  const pointer = new Vector2();
  const raycaster = new Raycaster();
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

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const devicePixelRatio = globalThis.devicePixelRatio;
    const pixelRatio = Math.min(
      Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
        ? devicePixelRatio
        : 1,
      maxPixelRatio,
    );
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, true);
    if (camera instanceof PerspectiveCamera) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
  };

  const detach = () => {
    resizeObserver?.disconnect();
    if (typeof window !== "undefined")
      window.removeEventListener("resize", resize);
    for (const [type, handler] of pointerHandlers)
      canvas.removeEventListener(type, handler);
    if (canvas.parentElement === container) container.removeChild(canvas);
  };

  try {
    resize();
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", resize);
    }

    if (options.onPointer) {
      for (const type of pointerEvents) {
        const handler = (nativeEvent: PointerEvent) => {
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
        };
        pointerHandlers.set(type, handler);
        canvas.addEventListener(type, handler);
      }
    }

    let previousTime: number | undefined;
    let elapsed = 0;
    await renderer.setAnimationLoop((time) => {
      if (disposePromise) return;
      const delta =
        previousTime === undefined
          ? 0
          : Math.max(0, (time - previousTime) / 1000);
      previousTime = time;
      elapsed += delta;
      options.onFrame?.({ time, delta, elapsed });
      renderer.render(scene, camera);
    });
  } catch (error) {
    detach();
    const errors = [error];
    try {
      await renderer.setAnimationLoop(null);
    } catch (stopError) {
      errors.push(stopError);
    }
    if (errors.length === 1) throw error;
    throw new AggregateError(errors, "Three.js canvas setup failed");
  }

  return {
    dispose() {
      disposePromise ??= Promise.resolve().then(async () => {
        const errors: unknown[] = [];
        try {
          await renderer.setAnimationLoop(null);
        } catch (error) {
          errors.push(error);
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
        if (errors.length > 0)
          throw new AggregateError(errors, "Three.js canvas cleanup failed");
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
