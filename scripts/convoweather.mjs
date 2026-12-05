/**
 * Weather overlay for the conversation view.
 *
 * Foundry draws weather inside the WebGL board canvas, which sits underneath
 * the conversation background <img>. To show weather on top of that
 * background, this module runs a small, separate PIXI application on its own
 * transparent <canvas>, inserted directly after the background image (so it
 * paints above it but below the conversation panels and buttons).
 *
 * The effects themselves are reused from Foundry's CONFIG.weatherEffects: the
 * same shader classes (rain, snow, fog) and the same particle config (autumn
 * leaves) and textures. Only the parts of Foundry's effect classes that depend
 * on the main board canvas (scene rect, depth mask, board ticker) are replaced.
 */

const WEATHER_CANVAS_ID = "convoui-weather";
const BACKGROUND_ID = "convoui-background";

/**
 * Foundry's weather shaders use SCREEN blending onto the opaque board. Our
 * overlay is transparent, so the shader layer is rendered offscreen and this
 * filter turns it into premultiplied colour with alpha = brightest channel.
 * Composited over the background by the browser, that closely matches a
 * screen blend (exact for the near-white tints Foundry uses).
 */
const SCREEN_TO_ALPHA_FRAG = `
    varying vec2 vTextureCoord;
    uniform sampler2D uSampler;
    void main() {
        vec4 c = texture2D(uSampler, vTextureCoord);
        float a = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(c.rgb, a);
    }
`;

/**
 * Screen-space stand-in for Foundry's WeatherShaderEffect / QuadMesh.
 * Same shader and geometry, but its per-frame uniforms come from this
 * overlay's renderer and ticker instead of the board canvas.
 */
class OverlayShaderEffect extends PIXI.Container {
    #geometry = new PIXI.Geometry()
        .addAttribute("aVertexPosition", [0, 0, 1, 0, 1, 1, 0, 1], 2)
        .addIndex([0, 1, 2, 0, 2, 3]);
    #state = PIXI.State.for2d();
    #ticker;
    #effectScale = { x: 1, y: 1 };
    #screenDimensions = [1, 1];
    #effectDimensions = [1, 1];

    constructor(config, shaderClass, ticker) {
        super();
        this.#ticker = ticker;
        this.shader = shaderClass.create();

        // These arrays are shared by reference with every other instance of
        // the shader class (shallow-copied defaults), including the board's
        // own weather. Give this instance its own so we never mutate those.
        const u = this.shader.uniforms;
        u.screenDimensions = this.#screenDimensions;
        u.effectDimensions = this.#effectDimensions;
        u.useOcclusion = false;
        u.useTerrain = false;
        u.occlusionTexture = PIXI.Texture.EMPTY;
        u.terrainTexture = PIXI.Texture.EMPTY;
        u.depthElevation = 1;

        this.configure(config ?? {});
    }

    get blendMode() {
        return this.#state.blendMode;
    }

    set blendMode(value) {
        this.#state.blendMode = value;
    }

    /** Mirrors WeatherShaderEffect#configure, but keeps the effect scale readable. */
    configure(config) {
        for (const [k, v] of Object.entries(config)) {
            if (k === "scale") {
                this.#effectScale.x = typeof v === "object" ? v.x : v;
                this.#effectScale.y = (typeof v === "object" ? v.y : v) ?? this.#effectScale.x;
            }
            else if (k === "scaleX") this.#effectScale.x = v ?? 1;
            else if (k === "scaleY") this.#effectScale.y = v ?? 1;
            else if (k in this.shader) this.shader[k] = v;
            else if (k in this.shader.uniforms) this.shader.uniforms[k] = v;
        }
    }

    /** @override */
    _render(renderer) {
        const u = this.shader.uniforms;
        u.alpha = this.worldAlpha;
        u.time += this.#ticker.deltaMS / 1000 * (this.shader.speed ?? 1);
        this.#screenDimensions[0] = renderer.screen.width;
        this.#screenDimensions[1] = renderer.screen.height;
        // Same formula as AbstractWeatherShader#_preRender, except the mesh is
        // in screen pixels rather than scene pixels. Dividing by WEATHER_ZOOM
        // draws it the size the board shows at that zoom level.
        this.#effectDimensions[0] = this.#effectScale.x * this.scale.x / (10000 * WEATHER_ZOOM);
        this.#effectDimensions[1] = this.#effectScale.y * this.scale.y / (10000 * WEATHER_ZOOM);
        u.translationMatrix = this.transform.worldTransform.toArray(true);

        renderer.batch.flush();
        renderer.state.set(this.#state);
        renderer.shader.bind(this.shader);
        renderer.geometry.bind(this.#geometry, this.shader);
        renderer.geometry.draw(PIXI.DRAW_MODES.TRIANGLES);
    }

    /** @override */
    _calculateBounds() {
        this._bounds.addFrame(this.transform, 0, 0, 1, 1);
    }

    /** @override */
    destroy(options) {
        super.destroy(options);
        this.#geometry.dispose();
        this.#geometry = null;
        this.shader = null;
        this.#state = null;
    }
}

/* -------------------------------------------- */
/*  Overlay state                               */
/* -------------------------------------------- */

let app = null;
let shaderLayer = null;
let particleLayer = null;
let emitters = [];
let activeKey = null;
let builtSize = { width: 0, height: 0 };

/**
 * Fixed zoom the weather is drawn at, as if the board were zoomed to this
 * level (1 = 100%). Deliberately not tied to the board's live zoom, since
 * nothing else in the conversation view changes with it.
 */
const WEATHER_ZOOM = 0.6;

/**
 * The weather key the overlay should currently show ("" for none), from the
 * active conversation's weather option ("scene" follows the viewed scene).
 */
function currentWeatherKey() {
    const setting = game.krisconvoui?.conversation?.weather ?? "scene";
    if (setting === "scene") return canvas?.scene?.weather || "";
    return setting || "";
}

/** True only while the conversation background is actually on screen. */
function backgroundVisible() {
    const background = document.getElementById(BACKGROUND_ID);
    if (!background || !background.isConnected || background.hidden) return false;
    return getComputedStyle(background).display !== "none";
}

function createApp() {
    app = new PIXI.Application({
        backgroundAlpha: 0,
        antialias: false,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
        resizeTo: window
    });

    const view = app.view;
    view.id = WEATHER_CANVAS_ID;
    view.classList.add("convoui-weather");
    // Start with the same dimming as the background (kept in sync by convoui.mjs)
    view.style.filter = document.getElementById(BACKGROUND_ID)?.style.filter ?? "";

    shaderLayer = new PIXI.Container();
    const filter = new PIXI.Filter(undefined, SCREEN_TO_ALPHA_FRAG);
    filter.resolution = app.renderer.resolution;
    shaderLayer.filters = [filter];
    shaderLayer.filterArea = app.screen;

    particleLayer = new PIXI.Container();
    particleLayer.scale.set(WEATHER_ZOOM);
    app.stage.addChild(shaderLayer, particleLayer);

    // Leaves spawn in a fixed rectangle, so rebuild when the window size changes.
    app.ticker.add(() => {
        const { width, height } = app.screen;
        if (width !== builtSize.width || height !== builtSize.height) buildEffects(activeKey);
    });
}

function destroyApp() {
    clearEffects();
    app?.destroy(true, { children: true });
    app = null;
    shaderLayer = null;
    particleLayer = null;
    activeKey = null;
}

function clearEffects() {
    for (const e of emitters) e.destroy();
    emitters = [];
    for (const child of [...(shaderLayer?.children ?? []), ...(particleLayer?.children ?? [])]) {
        child.destroy({ children: true });
    }
}

/**
 * Builds Foundry's leaves emitter config, sized to the overlay instead of the
 * scene. width/height are in board pixels (screen size / WEATHER_ZOOM), since
 * the particle layer is scaled by WEATHER_ZOOM.
 */
function createLeavesEmitter(baseConfig, width, height) {
    const container = particleLayer.addChild(new PIXI.Container());
    const config = foundry.utils.deepClone(baseConfig);
    // Foundry's density: a quarter leaf per grid square; 100px is the default grid size.
    const maxParticles = Math.max(1, Math.round((width / 100) * (height / 100) * 0.25));
    config.maxParticles = maxParticles;
    config.frequency = config.lifetime.min / maxParticles;
    config.behaviors.push({
        type: "spawnShape",
        config: { type: "rect", data: { x: 0, y: 0, w: width, h: height } }
    });
    config.autoUpdate = true;
    config.emit = true;
    emitters.push(new PIXI.particles.Emitter(container, config));
}

function buildEffects(key) {
    clearEffects();
    const { width, height } = app.screen;
    builtSize = { width, height };

    const weatherConfig = key ? CONFIG.weatherEffects[key] : null;
    if (!weatherConfig) return;

    const performanceMode = canvas?.performance?.mode ?? 2;
    let zIndex = 0;
    for (const effect of weatherConfig.effects ?? []) {
        // Same performance gating as Foundry's WeatherEffects layer
        const required = Number.isNumeric(effect.performanceLevel) ? effect.performanceLevel : 0;
        if (performanceMode < required) continue;

        try {
            if (effect.shaderClass) {
                const ec = new OverlayShaderEffect(effect.config, effect.shaderClass, app.ticker);
                ec.blendMode = effect.blendMode ?? PIXI.BLEND_MODES.NORMAL;
                ec.zIndex = effect.zIndex ?? zIndex++;
                ec.width = width;
                ec.height = height;
                shaderLayer.addChild(ec);
            }
            else if (effect.effectClass?.LEAF_CONFIG) {
                createLeavesEmitter(effect.effectClass.LEAF_CONFIG, width / WEATHER_ZOOM, height / WEATHER_ZOOM);
            }
            // Other (e.g. module-provided) effect classes are tied to the board
            // canvas and can't be reused here, so they are skipped.
        } catch (err) {
            console.error(`kris-convo-ui | Failed to build weather effect ${effect.id}:`, err);
        }
    }
    shaderLayer.sortChildren();
}

/** Places the overlay canvas directly after the background image. */
function placeCanvas() {
    const background = document.getElementById(BACKGROUND_ID);
    if (!background || !app) return;
    if (background.nextElementSibling !== app.view) background.after(app.view);
}

/**
 * Shows, hides or switches the conversation weather overlay to match the
 * background's visibility and the active conversation's weather option.
 */
export function updateConvoWeather() {
    watchBackground();
    const key = backgroundVisible() ? currentWeatherKey() : "";
    if (!key || !CONFIG.weatherEffects?.[key]) {
        if (app) destroyApp();
        return;
    }

    if (!app) createApp();
    placeCanvas();
    if (key !== activeKey) {
        activeKey = key;
        buildEffects(key);
    }
}

/*
 * Follow the background directly, so the weather disappears whenever the
 * background is hidden or removed -- whichever code path does it.
 */
let observedBackground = null;
const backgroundObserver = new MutationObserver(() => updateConvoWeather());

function watchBackground() {
    const background = document.getElementById(BACKGROUND_ID);
    if (background === observedBackground) return;
    backgroundObserver.disconnect();
    observedBackground = background;
    if (background) {
        backgroundObserver.observe(background, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
    }
}

// The background <img> is a direct child of <body>; catch it being added or removed.
new MutationObserver(() => updateConvoWeather()).observe(document.body, { childList: true });

// Re-sync when the viewed scene or its weather changes ("Same as scene" option).
Hooks.on("canvasReady", () => updateConvoWeather());
Hooks.on("updateScene", (scene, changes) => {
    if (scene === canvas?.scene && "weather" in changes) updateConvoWeather();
});
