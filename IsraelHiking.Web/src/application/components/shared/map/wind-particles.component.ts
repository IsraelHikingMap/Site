import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, OnChanges, SimpleChanges, viewChild } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { MapComponent } from "@maplibre/ngx-maplibre-gl";
import { App } from "@capacitor/app";
import { interval } from "rxjs";
import type { Map } from "maplibre-gl";

import { WeatherService } from "../../../services/weather.service";
import { LoggingService } from "../../../services/logging.service";
import type { WindData, WindLevel } from "../../../models";

/** How often the wind is checked again while the map is open, as the server publishes the wind of each hour */
const REFRESH_MILLISECONDS = 10 * 60 * 1000;

/** The map area each particle gets, so a phone and a desktop show the same density */
const SQUARE_PIXELS_PER_PARTICLE = 250;

/** Caps the particles of a large screen, as every particle is moved and drawn on every frame */
const MAX_PARTICLES = 3000;

/** How many frames a particle lives before it starts again elsewhere, which keeps the trails short and spread out */
const PARTICLE_FRAMES = 80;

/** How far a particle moves in a frame for each m/s of wind */
const PIXELS_PER_METER_PER_SECOND = 0.12;

/** How much of the trails is kept after each frame, the rest fades away */
const TRAIL_FADE = 0.92;

/** The wind in m/s that gets the last color, calm wind is blue and strong wind is red - the wind aloft is two to three times stronger */
const STRONG_WIND: Record<WindLevel, number> = { "10m": 20, "700hPa": 40 };

type WindParticle = {
    x: number;
    y: number;
    age: number;
};

/** The wind at any point, read from the grid the radar server publishes as a PNG */
class WindGrid {
    constructor(private readonly wind: WindData, private readonly pixels: Uint8ClampedArray) { }

    /** The eastward and northward wind in m/s, interpolated between the four grid points around the point */
    public getWindAt(lng: number, lat: number): [number, number] {
        const x = (lng - this.wind.west) / this.wind.resolution;
        const y = (this.wind.north - lat) / this.wind.resolution;
        const column = Math.floor(x);
        const row = Math.floor(y);
        const dx = x - column;
        const dy = y - row;
        const interpolate = (channel: number) =>
            this.getComponent(channel, column, row) * (1 - dx) * (1 - dy) +
            this.getComponent(channel, column + 1, row) * dx * (1 - dy) +
            this.getComponent(channel, column, row + 1) * (1 - dx) * dy +
            this.getComponent(channel, column + 1, row + 1) * dx * dy;
        return [interpolate(0), interpolate(1)];
    }

    /** Wraps around the antimeridian, since the map can show the world more than once, and stops at the poles */
    private getComponent(channel: number, column: number, row: number): number {
        const wrappedColumn = ((column % this.wind.width) + this.wind.width) % this.wind.width;
        const clampedRow = Math.max(0, Math.min(this.wind.height - 1, row));
        const value = this.pixels[(clampedRow * this.wind.width + wrappedColumn) * 4 + channel];
        return this.wind.min + value / 255 * (this.wind.max - this.wind.min);
    }
}

/**
 * Particles moving along the wind of the current hour, with fading trails, so the map shows which way it blows and how
 * strong it is. A particle moves in screen pixels, which keeps its direction true since the map is conformal. The trails
 * are cleared while the map moves, as they would smear across it.
 */
@Component({
    selector: "wind-particles",
    templateUrl: "./wind-particles.component.html"
})
export class WindParticlesComponent implements OnChanges {
    public readonly level = input.required<WindLevel>();

    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>("canvas");

    private readonly mapComponent = inject(MapComponent);
    private readonly weatherService = inject(WeatherService);
    private readonly loggingService = inject(LoggingService);
    private readonly destroyRef = inject(DestroyRef);

    private map: Map;
    private wind: WindData | null = null;
    private grid: WindGrid | null = null;
    private windPath: string | null = null;
    private particles: WindParticle[] = [];
    private animationFrame = 0;

    constructor() {
        afterNextRender(() => {
            this.mapComponent.mapLoad.subscribe(map => {
                this.map = map;
                map.on("moveend", () => this.resetParticles());
                map.on("resize", () => this.resetParticles());
                this.resetParticles();
                this.animationFrame = requestAnimationFrame(() => this.drawFrame());
                this.loadWind();
            });
        });
        this.destroyRef.onDestroy(() => cancelAnimationFrame(this.animationFrame));
        interval(REFRESH_MILLISECONDS).pipe(takeUntilDestroyed()).subscribe(() => this.loadWind());
        const appStateListener = App.addListener("appStateChange", state => state.isActive && this.loadWind());
        this.destroyRef.onDestroy(async () => (await appStateListener).remove());
    }

    public ngOnChanges(changes: SimpleChanges) {
        if (changes.level) {
            this.loadLevel();
        }
    }

    private async loadWind() {
        try {
            this.wind = await this.weatherService.getWind();
        } catch (ex) {
            this.loggingService.warning(`[Wind] Unable to load the wind: ${(ex as Error).message}`);
            return;
        }
        await this.loadLevel();
    }

    /**
     * Downloads the image of the level asked for, only when it is not already on screen - another hour or another level.
     * An image that arrives after the level changed again is dropped.
     */
    private async loadLevel() {
        const wind = this.wind;
        if (wind == null) {
            return;
        }
        const level = this.level();
        const path = wind.levels[level];
        if (path === this.windPath) {
            return;
        }
        this.windPath = path;
        try {
            const image = await createImageBitmap(await this.weatherService.getWindImage(wind, level),
                { colorSpaceConversion: "none", premultiplyAlpha: "none" });
            const canvas = document.createElement("canvas");
            canvas.width = wind.width;
            canvas.height = wind.height;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            context.drawImage(image, 0, 0);
            if (this.windPath !== path) {
                return;
            }
            this.grid = new WindGrid(wind, context.getImageData(0, 0, wind.width, wind.height).data);
        } catch (ex) {
            this.windPath = null;
            this.loggingService.warning(`[Wind] Unable to load the ${level} wind: ${(ex as Error).message}`);
        }
    }

    /** Sizes the canvas to the map in device pixels and scatters a new set of particles over it */
    private resetParticles() {
        const canvas = this.canvas().nativeElement;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = canvas.clientWidth * ratio;
        canvas.height = canvas.clientHeight * ratio;
        canvas.getContext("2d").setTransform(ratio, 0, 0, ratio, 0, 0);
        const count = Math.min(MAX_PARTICLES, Math.round(canvas.clientWidth * canvas.clientHeight / SQUARE_PIXELS_PER_PARTICLE));
        this.particles = Array.from({ length: count }, () => this.createParticle(Math.floor(Math.random() * PARTICLE_FRAMES)));
    }

    private createParticle(age: number): WindParticle {
        const canvas = this.canvas().nativeElement;
        return { x: Math.random() * canvas.clientWidth, y: Math.random() * canvas.clientHeight, age };
    }

    /** Fades the trails a little, then moves every particle one step along the wind and draws the step */
    private drawFrame() {
        this.animationFrame = requestAnimationFrame(() => this.drawFrame());
        const canvas = this.canvas().nativeElement;
        const context = canvas.getContext("2d");
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (this.grid == null || this.map.isMoving()) {
            context.clearRect(0, 0, width, height);
            return;
        }
        context.globalCompositeOperation = "destination-in";
        context.fillStyle = `rgba(0, 0, 0, ${TRAIL_FADE})`;
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = "source-over";
        context.lineWidth = 1.5;
        const strongWind = STRONG_WIND[this.level()];
        for (const particle of this.particles) {
            const lngLat = this.map.unproject([particle.x, particle.y]);
            const [u, v] = this.grid.getWindAt(lngLat.lng, lngLat.lat);
            const x = particle.x + u * PIXELS_PER_METER_PER_SECOND;
            const y = particle.y - v * PIXELS_PER_METER_PER_SECOND;
            context.strokeStyle = `hsla(${200 - 200 * Math.min(Math.hypot(u, v) / strongWind, 1)}, 85%, 40%, 0.9)`;
            context.beginPath();
            context.moveTo(particle.x, particle.y);
            context.lineTo(x, y);
            context.stroke();
            Object.assign(particle, { x, y, age: particle.age + 1 });
            if (particle.age > PARTICLE_FRAMES || x < 0 || y < 0 || x > width || y > height) {
                Object.assign(particle, this.createParticle(0));
            }
        }
    }
}
