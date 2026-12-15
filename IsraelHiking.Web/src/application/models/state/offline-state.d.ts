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
     * What the app store last answered about the subscription of the logged in user, for an issue report - such
     * as "active (until 2027-01-31)" or "never had". It is kept between restarts and a failed check keeps it, like
     * `isSubscribed`, so a check that fails offline does not hide what the app is running with.
     */
    deviceSubscriptionStatus: string;
    /** What the server last answered about the subscription of the logged in user, @see deviceSubscriptionStatus */
    serverSubscriptionStatus: string;
};
