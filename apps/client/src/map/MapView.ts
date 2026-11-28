import { Application, Container, Sprite, Texture, type FederatedPointerEvent } from "pixi.js";
import { colors } from "../theme.ts";
import { NO_ART, loadMapArt, type MapArt } from "./art.ts";
import { drawScenery, type Scenery } from "./drawScenery.ts";
import { drawCity, type DrawOptions } from "./drawCity.ts";
import { METRICS, fit, mapBounds, toScreen, zoomAt } from "./iso.ts";
import { MAX_HEIGHT } from "./style.ts";

interface Camera {
  scale: number;
  x: number;
  y: number;
}

/** A screen-sized overlay, clear in the middle and slightly darker towards the edges. */
function vignette(): Sprite {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.72);
    gradient.addColorStop(0, "rgba(16,28,12,0)");
    gradient.addColorStop(1, "rgba(16,28,12,0.38)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const sprite = new Sprite(Texture.from(canvas));
  sprite.eventMode = "none";
  return sprite;
}

/** A drag shorter than this many pixels still counts as a tap. */
const DRAG_THRESHOLD = 6;
export const ZOOM_STEP = 1.25;
/** How much closer than the whole city the first view shows the player's own district. */
const FOCUS_ZOOM = 2.6;
/** Zoom of the view on a gate during a siege replay: the gate, the road before it and the nearest streets. */
const GATE_ZOOM = 2;

export type SceneOptions = Omit<DrawOptions, "isDragging">;

/**
 * The PixiJS side of the city map: owns the application, the camera (drag to pan, wheel to zoom)
 * and the scene. React only creates it and passes new state in.
 */
export class MapView {
  private readonly app = new Application();
  private ready = false;
  private destroyed = false;
  private camera: Camera | null = null;
  private world: Container | null = null;
  private dragging = false;
  private dragStart: { x: number; y: number; camera: Camera } | null = null;
  private mapSize = 0;
  private pending: SceneOptions | null = null;
  private art: MapArt = NO_ART;
  private scenery: Scenery | null = null;
  private vignette: Sprite | null = null;
  private redrawQueued = false;

  /** One redraw for however many sprites finish loading in the same frame. */
  private redrawSoon(): void {
    if (this.redrawQueued) return;
    this.redrawQueued = true;
    requestAnimationFrame(() => {
      this.redrawQueued = false;
      if (this.ready && this.pending && !this.destroyed) this.setScene(this.pending);
    });
  }

  constructor(host: HTMLElement) {
    // The map draws placeholders until the art is in, then redraws with it, and again as building sprites arrive.
    void loadMapArt(() => this.redrawSoon()).then((art) => {
      this.art = art;
      if (this.ready && this.pending) this.setScene(this.pending);
    });
    void this.app
      .init({ resizeTo: host, background: colors.forest, antialias: true, autoDensity: true, resolution: window.devicePixelRatio })
      .then(() => {
        if (this.destroyed) {
          this.app.destroy(true, { children: true });
          return;
        }
        this.ready = true;
        host.appendChild(this.app.canvas);
        this.app.canvas.style.touchAction = "none";
        this.listen();
        if (this.pending) this.setScene(this.pending);
      });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.ready) this.app.destroy(true, { children: true });
  }

  /** Redraws the city; the camera stays where it is, except the first time when it fits the city. */
  setScene(options: SceneOptions): void {
    this.pending = options;
    if (!this.ready || this.destroyed) return;
    this.mapSize = options.city.layout.size;
    if (this.world) {
      this.app.stage.removeChild(this.world);
      // The scenery outlives the redraw: take it out before the rest goes.
      if (this.scenery) for (const layer of Object.values(this.scenery)) layer.removeFromParent();
      this.world.destroy({ children: true });
    }
    if (!this.scenery && Object.keys(this.art.ground).length > 0) {
      this.scenery = drawScenery(options.city.layout, this.art);
    }
    this.world = drawCity({ ...options, art: this.art, scenery: this.scenery, isDragging: () => this.dragging });
    this.app.stage.addChild(this.world);
    this.camera ??= this.focused(options);
    this.apply();
  }

  resize(): void {
    if (!this.ready) return;
    this.app.resize();

    this.apply();
  }

  zoom(factor: number, px = this.app.screen.width / 2, py = this.app.screen.height / 2): void {
    if (!this.camera) return;
    const fitted = this.fitted();
    this.camera = zoomAt(this.camera, factor, px, py, { min: fitted.scale * 0.8, max: Math.max(2, fitted.scale * 6) });
    this.apply();
  }

  reset(): void {
    if (!this.ready) return;
    this.camera = this.fitted();
    this.apply();
  }

  /** Centers the view on a grid point, zoomed in enough to see what happens around it. */
  focusOn(gx: number, gy: number): void {
    if (!this.ready || this.mapSize === 0) return;
    const fitted = this.fitted();
    const scale = fitted.scale * GATE_ZOOM;
    const point = toScreen(gx, gy, METRICS, 0.5);
    const { width, height } = this.app.screen;
    // A little right of and below the middle, so the replay panel in the top left corner does not hide it.
    this.camera = { scale, x: width * 0.6 - point.x * scale, y: height * 0.6 - point.y * scale };
    this.apply();
  }

  /** The first view: centered on the house's city plots and zoomed in, so the player sees their own settlement. */
  private focused(options: SceneOptions): Camera {
    const fitted = this.fitted();
    const own = options.city.plots.filter((p) => p.ownerHouseId === options.houseId);
    const centerOn = own.some((p) => p.kind === "city") ? own.filter((p) => p.kind === "city") : own;
    if (centerOn.length === 0) return fitted;
    const points = centerOn.map((p) => toScreen(p.x + 0.5, p.y + 0.5, METRICS, 0.4));
    const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const scale = fitted.scale * FOCUS_ZOOM;
    const { width, height } = this.app.screen;
    return { scale, x: width / 2 - cx * scale, y: height / 2 - cy * scale };
  }

  private fitted(): Camera {
    return fit(mapBounds(this.mapSize, MAX_HEIGHT), this.app.screen.width, this.app.screen.height);
  }

  private apply(): void {
    if (!this.world || !this.camera) return;
    this.world.scale.set(this.camera.scale);
    this.world.position.set(this.camera.x, this.camera.y);
    // A soft darkening towards the edges of the view, over the map and fixed to the screen.
    this.vignette ??= vignette();
    this.vignette.width = this.app.screen.width;
    this.vignette.height = this.app.screen.height;
    this.app.stage.addChild(this.vignette);
  }

  private listen(): void {
    const stage = this.app.stage;
    stage.eventMode = "static";
    stage.hitArea = this.app.screen;

    stage.on("pointerdown", (e: FederatedPointerEvent) => {
      if (!this.camera) return;
      this.dragStart = { x: e.global.x, y: e.global.y, camera: { ...this.camera } };
      this.dragging = false;
    });
    stage.on("globalpointermove", (e: FederatedPointerEvent) => {
      const start = this.dragStart;
      if (!start) return;
      const dx = e.global.x - start.x;
      const dy = e.global.y - start.y;
      if (!this.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      this.dragging = true;
      this.camera = { ...start.camera, x: start.camera.x + dx, y: start.camera.y + dy };
      this.apply();
    });
    const end = () => {
      this.dragStart = null;
      // Tap handlers of this same pointerup still see the drag; clear it afterwards.
      setTimeout(() => (this.dragging = false), 0);
    };
    stage.on("pointerup", end);
    stage.on("pointerupoutside", end);

    this.app.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = this.app.canvas.getBoundingClientRect();
        this.zoom(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, e.clientX - rect.left, e.clientY - rect.top);
      },
      { passive: false },
    );
  }
}
