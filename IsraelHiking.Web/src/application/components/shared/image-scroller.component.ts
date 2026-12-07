import { Component, ElementRef, Injector, OnChanges, SimpleChanges, afterNextRender, input, inject, model, output, signal, computed, viewChild } from "@angular/core";
import { MatAnchor, MatIconButton } from "@angular/material/button";
import { Dir } from "@angular/cdk/bidi";
import { AnimationOptions, LottieComponent } from "ngx-lottie";

import { ImageAttributionComponent } from "./image-attribution.component";
import { ImageCaptureDirective } from "../../directives/image-capture.directive";
import { AnalyticsDirective } from "../../directives/analytics.directive";
import { ResourcesService } from "../../services/resources.service";
import { FileService, HTMLElementInputChangeEvent } from "../../services/file.service";
import { ImageGalleryService } from "../../services/image-gallery.service";
import { ImageResizeService } from "../../services/image-resize.service";

@Component({
    selector: "image-scroller",
    templateUrl: "./image-scroller.component.html",
    imports: [LottieComponent, MatAnchor, ImageCaptureDirective, AnalyticsDirective, MatIconButton, Dir, ImageAttributionComponent]
})
export class ImageScrollerComponent implements OnChanges {
    public readonly lottiePOI: AnimationOptions = {
        path: "content/lottie/placeholder-scenery.json"
    };

    private readonly currentIndex = signal(0);
    private readonly strip = viewChild<ElementRef<HTMLElement>>("strip");

    public readonly images = model<string[]>();
    public readonly canEdit = input<boolean>();

    public currentImageChanged = output<string>();

    public readonly resources = inject(ResourcesService);

    private readonly fileService = inject(FileService);
    private readonly imageGalleryService = inject(ImageGalleryService);
    private readonly imageResizeService = inject(ImageResizeService);
    private readonly injector = inject(Injector);

    public readonly hasNext = computed(() => this.currentIndex() < this.images().length - 1);

    public readonly hasPrevious = computed(() => this.currentIndex() > 0);

    public readonly getCurrentValue = computed(() => {
        if (this.images().length === 0) {
            return null;
        }
        return this.images()[this.currentIndex()];
    });

    public readonly getIndexString = computed(() => `${this.currentIndex() + 1} / ${this.images().length}`);

    public readonly resizedImages = computed(() => this.images().map(imageUrl => this.resources.getResizedImageUrl(imageUrl, 960)));

    public ngOnChanges(changes: SimpleChanges<ImageScrollerComponent>): void {
        if (changes.images) {
            this.currentIndex.set(0);
            this.strip()?.nativeElement.scrollTo({ left: 0 });
        }
    }

    public next() {
        this.scrollTo(this.currentIndex() + 1);
    }

    public previous() {
        this.scrollTo(this.currentIndex() - 1);
    }

    /**
     * The strip is swiped natively, so the current image is the one its scroll position has snapped to.
     * In a right to left layout the browser reports that position as negative.
     */
    public onScroll() {
        const strip = this.strip().nativeElement;
        const index = Math.round(Math.abs(strip.scrollLeft) / strip.clientWidth);
        if (index !== this.currentIndex()) {
            this.currentIndex.set(index);
            this.currentImageChanged.emit(this.getCurrentValue());
        }
    }

    private scrollTo(index: number) {
        const strip = this.strip().nativeElement;
        const direction = getComputedStyle(strip).direction === "rtl" ? -1 : 1;
        strip.scrollTo({ left: direction * index * strip.clientWidth, behavior: "smooth" });
    }

    public remove(): void {
        const indexToRemove = this.currentIndex();
        this.images.update(images => images.filter((_, index) => index !== indexToRemove));
        this.currentIndex.set(Math.max(0, Math.min(indexToRemove, this.images().length - 1)));
    }

    public onFileInputChanged(event: Event | HTMLElementInputChangeEvent) {
        this.onFileDrop(event);
    }

    public async onFileDrop(event: DragEvent | Event | HTMLElementInputChangeEvent) {
        event.preventDefault();
        event.stopPropagation();
        if (this.canEdit() === false) {
            return;
        }
        const files = this.fileService.getFilesFromEvent(event);
        for (const file of files) {
            const data = await this.imageResizeService.resizeImage(file);
            this.images.update(images => [...images, data]);
            afterNextRender(() => this.scrollTo(this.images().length - 1), { injector: this.injector });
        }
    }

    public showImage() {
        const imagesUrls = [];
        for (const imageUrl of this.images()) {
            const imageUrlToPush = this.resources.getResizedImageUrl(imageUrl, 1920);
            imagesUrls.push(imageUrlToPush);
        }
        this.imageGalleryService.open(imagesUrls, this.currentIndex());
    }
}
