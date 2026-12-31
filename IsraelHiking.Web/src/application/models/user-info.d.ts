export type UserInfo = {
    displayName: string;
    /** A data url, so that the picture shows offline, or its address when it could not be downloaded */
    imageUrl: string;
    id: string;
    changeSets: number;
};
