import { Component, input } from "@angular/core";

import type { DeviceProvider } from "../../services/device-providers/device-provider";

/**
 * A device provider's app icon followed by its name, sized by the height given to the element.
 */
@Component({
    selector: "device-provider-logo",
    templateUrl: "./device-provider-logo.component.html",
    host: { class: "inline-flex items-center gap-2" }
})
export class DeviceProviderLogoComponent {
    public readonly provider = input.required<DeviceProvider>();
}
