import { inject, Service, signal } from "@angular/core";
import type { Immutable } from "immer";

import { MapService } from "./map.service";
import { DefaultStyleService } from "./default-style.service";
import type { EditableLayer } from "../models";

/**
 * Images of the user's style (json) layers, which have no tile to show. Each is rendered once, in a hidden map over
 * the same place as the images of the built-in layers, so the layers panel shows what the map looks like instead of
 * the layer's initials. The images are kept for the session only.
 */
@Service()
export class StyleThumbnailService {
    private static readonly SIZE = 128;
    private static readonly CENTER: [number, number] = [35.03, 32.73];
    private static readonly ZOOM = 11;
    private static readonly TIMEOUT = 15000;

    private readonly mapService = inject(MapService);
    private readonly defaultStyleService = inject(DefaultStyleService);

    private readonly images = signal<Record<string, string | null>>({});
    private readonly requested = new Set<string>();
    private queue = Promise.resolve();

    /**
     * The image of the layer, or null while it is rendered or when it could not be. Asking for it the first time
     * queues it, one map at a time, since a browser allows only a few WebGL contexts.
     */
    public get(layer: Immutable<EditableLayer>): string | null {
        const address = layer.address ?? "";
        if (!/\.json(\?.+)?$/i.test(address)) {
            return null;
        }
        if (!this.requested.has(address)) {
            this.requested.add(address);
            this.queue = this.queue.then(() => this.render(layer));
        }
        return this.images()[address] ?? null;
    }

    private async render(layer: Immutable<EditableLayer>): Promise<void> {
        const container = document.createElement("div");
        container.style.cssText = `position:absolute;left:-10000px;top:0;width:${StyleThumbnailService.SIZE}px;height:${StyleThumbnailService.SIZE}px`;
        document.body.appendChild(container);
        let image: string | null = null;
        try {
            await this.mapService.initialize();
            const maplibregl = await import("maplibre-gl");
            const style = await this.defaultStyleService.getSourcesAndLayers({ ...layer, opacity: 1 } as EditableLayer, true, "online-only");
            const map = new maplibregl.Map({
                container,
                style,
                center: StyleThumbnailService.CENTER,
                zoom: StyleThumbnailService.ZOOM,
                interactive: false,
                attributionControl: false,
                fadeDuration: 0,
                canvasContextAttributes: { preserveDrawingBuffer: true }
            });
            try {
                await Promise.race([
                    new Promise<void>(resolve => map.once("idle", () => resolve())),
                    new Promise<void>((_, reject) => setTimeout(() => reject(new Error("timeout")), StyleThumbnailService.TIMEOUT))
                ]);
                image = map.getCanvas().toDataURL("image/webp", 0.85);
            } finally {
                map.remove();
            }
        } catch {
            image = null;
        } finally {
            container.remove();
        }
        this.images.update(images => ({ ...images, [layer.address]: image }));
    }
}
