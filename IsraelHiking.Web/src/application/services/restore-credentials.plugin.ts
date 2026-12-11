import { registerPlugin } from "@capacitor/core";

/**
 * The native Android Restore Credentials plugin, see android/.../com/mapeak/restore/RestoreCredentialsPlugin.kt.
 * This file is the boundary of that plugin - when it is extracted to its own capacitor plugin
 * this is the only file that should be replaced by an import from it.
 */
export interface RestoreCredentialsPlugin {
    /**
     * Creates the restore key, replacing the one there is, so that the user id is restored on the next
     * device. The user id has to fit in 64 bytes.
     */
    createRestoreCredential(options: { userId: string; userName: string }): Promise<void>;
    /**
     * The user id of the restore key the previous device backed up, without one when there is none.
     */
    getRestoreCredential(): Promise<{ userId?: string }>;
    /**
     * Deletes the restore key, so that signing out is not undone on the next device.
     */
    clearRestoreCredential(): Promise<void>;
}

export const RestoreCredentials = registerPlugin<RestoreCredentialsPlugin>("RestoreCredentials");
