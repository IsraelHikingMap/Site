"use strict";

import type { components } from "../src/application/models/user-data.g.d.ts";
import { RouteStatisticsService } from "../src/application/services/route-statistics.service";

/**
 * Copies the hikes of Nakeb into public shares of Nakeb's OSM user, so user-data serves them in /PublicRoutes
 * and planet-search draws them like any other public route. Running it again brings the shares in line with the
 * site: new hikes are added, modified hikes are updated and removed hikes are deleted, matching a share to its
 * hike by its website. Run it with "OSM_TOKEN=<token> npm run import-nakeb", which bundles it with esbuild so it
 * measures a route with the app's own statistics. Add "-- --dry-run" to only print what would change, or
 * "-- --update-all" to rewrite every share after the way a hike is converted has changed.
 */

type ShareUrl = components["schemas"]["ShareUrl"];
type LatLngAltTime = components["schemas"]["LatLngAltTime"];
type Difficulty = ShareUrl["difficulty"];

/** An item of the hikes list of the Nakeb API, which holds everything needed to tell whether a hike changed */
type NakebHikeSummary = {
    id: number;
    title: string;
    last_modified: string;
    link: string;
    length: number;
};

/** A hike of the Nakeb API as returned for its id */
type NakebHike = NakebHikeSummary & {
    start: LatLngAltTime;
    picture: string;
    attributes: string[];
    prolog: string;
    level: string;
    latlngs: LatLngAltTime[];
    markers: { latlng: LatLngAltTime; title: string }[];
};

const NAKEB_HIKES_ADDRESS = "https://www.nakeb.co.il/api/hikes";
const NAKEB_HIKE_LINK_PREFIX = "https://www.nakeb.co.il/hike/";
const SHARES_ADDRESS = "https://mapeak.com/api/urls/";
const OSM_USER_DETAILS_ADDRESS = "https://api.openstreetmap.org/api/0.6/user/details.json";
/** The OSM user "נָאקֶבּ", the shares are only written with its token so they are never created under someone else */
const NAKEB_OSM_USER_ID = "24882048";
/** Every Nakeb hike title ends with the site's name, which the share is already credited to */
const NAKEB_TITLE_SUFFIX = " - אתר נָאקֶבּ";
const DIFFICULTY_BY_LEVEL: Record<string, Difficulty> = {
    "קל": "Easy",
    "בינוני": "Moderate",
    "מיטיבי לכת": "Hard"
};
/** Spaces the requests to the Nakeb site so a run does not load it */
const NAKEB_REQUEST_DELAY_MS = 200;
const routeStatisticsService = new RouteStatisticsService();

await main();

async function main() {
    const token = process.env.OSM_TOKEN;
    if (!token) {
        throw new Error("Set OSM_TOKEN to the OSM access token of the Nakeb user");
    }
    const isDryRun = process.argv.includes("--dry-run");
    const isUpdateAll = process.argv.includes("--update-all");
    await assertNakebUser(token);
    const summaries = (await getJson<NakebHikeSummary[]>(NAKEB_HIKES_ADDRESS)).filter(s => isHike(s));
    const shares = (await getJson<ShareUrl[]>(SHARES_ADDRESS, token)).filter(s => s.website?.startsWith(NAKEB_HIKE_LINK_PREFIX));
    const sharesByLink = new Map(shares.map(s => [s.website, s]));
    const links = new Set(summaries.map(s => s.link));
    const counts = { created: 0, updated: 0, deleted: 0, unchanged: 0 };
    for (const summary of summaries) {
        const share = sharesByLink.get(summary.link);
        if (share != null && !isUpdateAll && !isModifiedSince(summary, share)) {
            counts.unchanged++;
            continue;
        }
        console.log(`${share == null ? "Creating" : "Updating"} ${summary.link} ${summary.title}`);
        if (!isDryRun) {
            const hike = await getJson<NakebHike>(`${NAKEB_HIKES_ADDRESS}/${summary.id}`);
            const shareUrl = await toShareUrl(hike);
            await (share == null ? createShare(shareUrl, token) : updateShare(share.id, shareUrl, token));
            await new Promise(resolve => setTimeout(resolve, NAKEB_REQUEST_DELAY_MS));
        }
        counts[share == null ? "created" : "updated"]++;
    }
    for (const share of shares.filter(s => !links.has(s.website))) {
        console.log(`Deleting ${share.website} ${share.title}`);
        if (!isDryRun) {
            await sendJson(`${SHARES_ADDRESS}${share.id}`, "DELETE", token);
        }
        counts.deleted++;
    }
    console.log(`${isDryRun ? "Dry run: " : ""}${JSON.stringify(counts)}`);
}

async function assertNakebUser(token: string) {
    const details = await getJson<{ user: { id: number; display_name: string } }>(OSM_USER_DETAILS_ADDRESS, token);
    if (String(details.user.id) !== NAKEB_OSM_USER_ID) {
        throw new Error(`The token belongs to ${details.user.display_name} (${details.user.id}) and not to the Nakeb user ${NAKEB_OSM_USER_ID}`);
    }
}

/** Nakeb publishes a few placeholder hikes, such as "Mr.", which have no route and so a length of 0 */
function isHike(summary: NakebHikeSummary): boolean {
    return summary.length > 0;
}

/**
 * Nakeb does not say which time zone its modification time is in, reading it as UTC places it at or after the
 * real time, so a hike that was edited around the time its share was written is updated again rather than missed.
 */
function isModifiedSince(summary: NakebHikeSummary, share: ShareUrl): boolean {
    return new Date(summary.last_modified.replace(" ", "T") + "Z") > new Date(share.lastModifiedDate);
}

/**
 * The share of a hike, made the way the share dialog makes one from a route. The hike's picture is its preview,
 * which the app credits to the share's user and links to the share's website, the hike's page.
 */
async function toShareUrl(hike: NakebHike): Promise<ShareUrl> {
    const title = hike.title.endsWith(NAKEB_TITLE_SUFFIX) ? hike.title.slice(0, -NAKEB_TITLE_SUFFIX.length) : hike.title;
    const description = getDescription(hike);
    const first = hike.latlngs[0];
    const last = hike.latlngs[hike.latlngs.length - 1];
    const statistics = routeStatisticsService.getStatisticsForStandAloneRoute(hike.latlngs);
    return {
        osmUserId: NAKEB_OSM_USER_ID,
        title,
        description,
        type: "Hiking",
        difficulty: DIFFICULTY_BY_LEVEL[hike.level] ?? "Unknown",
        length: statistics.length,
        gain: statistics.gain,
        loss: statistics.loss,
        start: first,
        website: hike.link,
        public: true,
        base64Preview: await getPictureAsDataUrl(hike.picture),
        dataContainer: {
            northEast: { lat: Math.max(...hike.latlngs.map(l => l.lat)), lng: Math.max(...hike.latlngs.map(l => l.lng)) },
            southWest: { lat: Math.min(...hike.latlngs.map(l => l.lat)), lng: Math.min(...hike.latlngs.map(l => l.lng)) },
            overlays: [],
            routes: [{
                name: title,
                description,
                markers: hike.markers.map(m => ({ latlng: m.latlng, title: m.title })),
                segments: [
                    { routingType: "Hike", routePoint: first, latlngs: [first, first] },
                    { routingType: "Hike", routePoint: last, latlngs: hike.latlngs }
                ]
            }]
        }
    };
}

/** The same text the app showed for a Nakeb hike when it read it from the Nakeb API */
function getDescription(hike: NakebHike): string {
    let description = (hike.prolog ?? "").trim();
    if (description && !description.endsWith(".")) {
        description += ".";
    }
    if (hike.attributes.length > 0) {
        description += `\n${hike.attributes.join(", ")}.`;
    }
    return description.trim();
}

/** A hike without a picture gets the preview user-data has for a share without one, which is none */
async function getPictureAsDataUrl(address: string): Promise<string | null> {
    const response = await fetch(address);
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.startsWith("image/")) {
        return null;
    }
    const base64 = Buffer.from(await response.arrayBuffer()).toString("base64");
    return `data:${contentType};base64,${base64}`;
}

/** user-data makes a share public only for a partner, which it checks when a share is updated, so a share that was not created public is updated to be */
async function createShare(shareUrl: ShareUrl, token: string) {
    const created = await sendJson<ShareUrl>(SHARES_ADDRESS, "POST", token, shareUrl);
    if (!created.public) {
        await updateShare(created.id, shareUrl, token);
    }
}

async function updateShare(id: string, shareUrl: ShareUrl, token: string) {
    const updated = await sendJson<ShareUrl>(`${SHARES_ADDRESS}${id}`, "PUT", token, shareUrl);
    if (!updated.public) {
        throw new Error(`Share ${id} is not public, add ${NAKEB_OSM_USER_ID} to the partners of user-data`);
    }
}

async function getJson<T>(address: string, token?: string): Promise<T> {
    return sendJson<T>(address, "GET", token);
}

/** A redirect fails the request, since fetch follows one by turning a POST or a PUT into a GET */
async function sendJson<T>(address: string, method: string, token?: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }
    const response = await fetch(address, { method, headers, redirect: "error", body: body === undefined ? undefined : JSON.stringify(body) });
    if (!response.ok) {
        throw new Error(`${method} ${address} failed with ${response.status}: ${await response.text()}`);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
}
