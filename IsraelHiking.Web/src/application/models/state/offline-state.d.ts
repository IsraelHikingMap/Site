export type OfflineState = {
    /**
     * `true` after a user made a purchase of the subscription 
     */
    isSubscribed: boolean;
    /**
     * A Queue to represent the IDs of items waiting to be uploaded to the server
     */
    uploadPoiQueue: string[];
    /**
     * The last time the app detected that the user is offline
     */
    lastOfflineDetectedDate: Date | null;
    /**
     * What the app store last answered about the subscription, for an issue report next to `isSubscribed` - such
     * as "active (until 2027-01-31)", "never had" or "failed (...)".
     */
    subscriptionStatus: string;
};
