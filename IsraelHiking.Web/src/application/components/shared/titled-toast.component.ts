import { Component, inject } from "@angular/core";
import { MAT_SNACK_BAR_DATA, MatSnackBarLabel } from "@angular/material/snack-bar";

export type TitledToastData = {
    title: string;
    message: string;
};

/**
 * A toast with a title above its message, both clamped to a few lines, so that a long title or message, like the ones
 * a share is saved with, does not cover the map.
 */
@Component({
    selector: "titled-toast",
    templateUrl: "./titled-toast.component.html",
    imports: [MatSnackBarLabel]
})
export class TitledToastComponent {
    public readonly data = inject<TitledToastData>(MAT_SNACK_BAR_DATA);
}
