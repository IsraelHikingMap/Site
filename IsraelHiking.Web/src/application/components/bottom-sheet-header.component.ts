import { Component, OnInit, TemplateRef, ViewContainerRef, inject, viewChild, DestroyRef } from "@angular/core";

import { BottomSheetComponent } from "./bottom-sheet.component";

/**
 * The header of what a bottom sheet shows - the part a minimized sheet keeps. Its content is kept as a template,
 * like the content of a `mat-tab`, so a sheet above it, even one reached through another component's template,
 * draws it above its scrolling content. Anywhere else, such as the desktop sidebar, it is drawn in place.
 */
@Component({
    selector: "bottom-sheet-header",
    template: "<ng-template><ng-content></ng-content></ng-template>"
})
export class BottomSheetHeaderComponent implements OnInit {
    private readonly content = viewChild.required(TemplateRef);
    private readonly sheet = inject(BottomSheetComponent, { optional: true });
    private readonly viewContainer = inject(ViewContainerRef);
    private readonly destroyRef = inject(DestroyRef);

    public ngOnInit() {
        const template = this.content();
        if (this.sheet == null) {
            this.viewContainer.createEmbeddedView(template);
            return;
        }
        this.sheet.header.set(template);
        this.destroyRef.onDestroy(() => {
            if (this.sheet.header() === template) {
                this.sheet.header.set(null);
            }
        });
    }
}
