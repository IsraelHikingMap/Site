package com.mapeak.car

import androidx.car.app.navigation.model.Maneuver
import com.valhalla.api.models.RouteLeg
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.maplibre.android.geometry.LatLng
import org.maplibre.geojson.utils.PolylineUtils

/**
 * A turn along the route. Android for Cars requires navigation apps to provide turn-by-turn
 * directions. These come from the map-match backend when available (see [fromInstructions]) and
 * otherwise fall back to turns synthesized from the polyline geometry (see [CarManeuverGenerator]).
 * [cue] is the instruction text: backend instructions are already localized and used as-is, while
 * synthesized cues are English [CarTranslations] keys (translation falls back to the key itself).
 * [distanceAlongRouteM] is measured from the start of the route. [roundaboutExitNumber] is set only
 * for roundabout maneuvers (Android requires it to render the roundabout), null otherwise.
 */
data class CarManeuver(
        val type: Int,
        val cue: String,
        val distanceAlongRouteM: Double,
        val roundaboutExitNumber: Int? = null
) {

    fun toJson(): JSONObject =
            JSONObject()
                    .put("type", type)
                    .put("cue", cue)
                    .put("distanceAlongRouteM", distanceAlongRouteM)
                    .put("roundaboutExitNumber", roundaboutExitNumber)

    companion object {
        private const val POLYLINE_PRECISION = 6

        @Throws(JSONException::class)
        fun fromJson(json: JSONObject): CarManeuver =
                CarManeuver(
                        json.getInt("type"),
                        json.getString("cue"),
                        json.getDouble("distanceAlongRouteM"),
                        if (json.isNull("roundaboutExitNumber")) null
                        else json.getInt("roundaboutExitNumber")
                )

        /**
         * Build maneuvers from the v2 `instructions` array returned by the map-match endpoint
         * (requested with instructionsFormat=v2). Each instruction carries the length of its own
         * segment in `distanceMeters`; the maneuver is performed at the start of that segment, so
         * its distance-from-start is the running total of the preceding instructions' lengths.
         * `text` is already localized by the backend (the language is sent with the request), so it
         * is used directly as the cue.
         */
        fun fromInstructions(instructions: JSONArray): List<CarManeuver> {
            val maneuvers = ArrayList<CarManeuver>(instructions.length())
            var cumulative = 0.0
            for (i in 0 until instructions.length()) {
                val instruction = instructions.optJSONObject(i) ?: continue
                val type = instruction.optString("type")
                val text = instruction.optString("text")
                val exitNumber =
                        if (instruction.isNull("roundaboutExitNumber")) null
                        else instruction.optInt("roundaboutExitNumber")
                maneuvers.add(
                        toManeuver(RouteManeuverType.fromWire(type), text, cumulative, exitNumber)
                )
                cumulative += instruction.optDouble("distanceMeters", 0.0)
            }
            return maneuvers
        }

        /**
         * Build maneuvers from valhalla's own leg, as it comes back from an offline trace of
         * [points]. They are measured from the first point to the last one exactly as the backend
         * does it (see ValhallaGateway.MeasureInstructions), so a route matched on the device gets
         * the same turns as one matched by the server.
         */
        fun fromValhallaLeg(leg: RouteLeg, points: List<LatLng>): List<CarManeuver> {
            val road =
                    PolylineUtils.decode(leg.shape, POLYLINE_PRECISION).map {
                        LatLng(it.latitude(), it.longitude())
                    }
            val line = listOf(points.first()) + road + points.last()
            val distances = CarRouteData(lngLats = line).distancesAlongRouteMeters
            return leg.maneuvers.mapIndexed { index, maneuver ->
                toManeuver(
                        RouteManeuverType.fromValhalla(maneuver.type),
                        maneuver.instruction,
                        when (index) {
                            0 -> 0.0
                            leg.maneuvers.lastIndex -> distances.last()
                            else -> distances[maneuver.beginShapeIndex + 1]
                        },
                        maneuver.roundaboutExitCount
                )
            }
        }

        /**
         * Builds a single maneuver. A roundabout needs a valid exit number (>= 1) to render, so
         * without one it falls back to a plain straight maneuver rather than crashing the maneuver
         * builder. Neither the backend nor valhalla provides a circulation direction (this is a
         * worldwide app), and only the exit number is shown, so the arbitrary-but-required
         * direction is left at counter-clockwise.
         */
        private fun toManeuver(
                maneuverType: RouteManeuverType,
                text: String,
                distanceAlongRouteM: Double,
                exitNumber: Int?
        ): CarManeuver {
            if (maneuverType == RouteManeuverType.ROUNDABOUT) {
                return if (exitNumber != null && exitNumber >= 1) {
                    CarManeuver(maneuverType.androidType, text, distanceAlongRouteM, exitNumber)
                } else {
                    CarManeuver(Maneuver.TYPE_STRAIGHT, text, distanceAlongRouteM)
                }
            }
            return CarManeuver(maneuverType.androidType, text, distanceAlongRouteM)
        }
    }
}

/**
 * The normalized, engine-agnostic maneuver kinds shared with the backend v2 instructions model
 * (mirrors IsraelHiking.Common.Api.ManeuverType), each paired with the Android for Cars maneuver
 * type it renders as. Kinds without a dedicated turn (continue/ferry-exit, and any unknown
 * future kind) render as a plain straight maneuver. Only the enter-and-exit types carry an exit
 * number, so leaving the roundabout does not take one.
 */
private enum class RouteManeuverType(val wire: String, val androidType: Int) {
    DEPART("depart", Maneuver.TYPE_DEPART),
    ARRIVE("arrive", Maneuver.TYPE_DESTINATION),
    SLIGHT_LEFT("slight-left", Maneuver.TYPE_TURN_SLIGHT_LEFT),
    LEFT("left", Maneuver.TYPE_TURN_NORMAL_LEFT),
    SHARP_LEFT("sharp-left", Maneuver.TYPE_TURN_SHARP_LEFT),
    UTURN_LEFT("uturn-left", Maneuver.TYPE_U_TURN_LEFT),
    SLIGHT_RIGHT("slight-right", Maneuver.TYPE_TURN_SLIGHT_RIGHT),
    RIGHT("right", Maneuver.TYPE_TURN_NORMAL_RIGHT),
    SHARP_RIGHT("sharp-right", Maneuver.TYPE_TURN_SHARP_RIGHT),
    UTURN_RIGHT("uturn-right", Maneuver.TYPE_U_TURN_RIGHT),
    KEEP_LEFT("keep-left", Maneuver.TYPE_KEEP_LEFT),
    KEEP_RIGHT("keep-right", Maneuver.TYPE_KEEP_RIGHT),
    RAMP_LEFT("ramp-left", Maneuver.TYPE_ON_RAMP_NORMAL_LEFT),
    RAMP_RIGHT("ramp-right", Maneuver.TYPE_ON_RAMP_NORMAL_RIGHT),
    MERGE("merge", Maneuver.TYPE_MERGE_SIDE_UNSPECIFIED),
    ROUNDABOUT("roundabout", Maneuver.TYPE_ROUNDABOUT_ENTER_AND_EXIT_CCW),
    ROUNDABOUT_EXIT("roundabout-exit", Maneuver.TYPE_ROUNDABOUT_EXIT_CCW),
    FERRY_ENTER("ferry-enter", Maneuver.TYPE_FERRY_BOAT),
    CONTINUE("continue", Maneuver.TYPE_STRAIGHT);

    companion object {
        private val byWire = values().associateBy { it.wire }

        /** Resolves a wire value, mapping unknown/forward-compatible kinds to [CONTINUE]. */
        fun fromWire(wire: String): RouteManeuverType = byWire[wire] ?: CONTINUE

        /**
         * Resolves one of valhalla's numeric maneuver types, which is what an offline trace
         * returns, the same way the backend resolves it for the v2 instructions (see
         * ValhallaGateway.ToManeuverType). Kinds without a turn of their own - continue, becomes,
         * the exit of a roundabout or of a ferry, and transit - fall through to [CONTINUE].
         */
        fun fromValhalla(type: Int): RouteManeuverType =
                when (type) {
                    1, 2, 3 -> DEPART
                    4, 5, 6 -> ARRIVE
                    9 -> SLIGHT_RIGHT
                    10 -> RIGHT
                    11 -> SHARP_RIGHT
                    12 -> UTURN_RIGHT
                    13 -> UTURN_LEFT
                    14 -> SHARP_LEFT
                    15 -> LEFT
                    16 -> SLIGHT_LEFT
                    18, 20 -> RAMP_RIGHT
                    19, 21 -> RAMP_LEFT
                    23 -> KEEP_RIGHT
                    24 -> KEEP_LEFT
                    25, 37, 38 -> MERGE
                    26 -> ROUNDABOUT
                    27 -> ROUNDABOUT_EXIT
                    28 -> FERRY_ENTER
                    else -> CONTINUE
                }
    }
}

/**
 * Turns a route polyline into an ordered list of [CarManeuver]s (depart … turns … destination).
 * A line that goes back on itself does not tell the side of the U-turn, so it is to the left.
 */
object CarManeuverGenerator {
    private const val MIN_TURN_DEG = 30.0
    private const val SLIGHT_MAX_DEG = 45.0
    private const val NORMAL_MAX_DEG = 120.0
    private const val SHARP_MAX_DEG = 160.0
    private const val BACK_ON_ITSELF_MIN_DEG = 179.0
    // Don't emit two maneuvers closer than this — collapses shape-point jitter into one turn.
    private const val MIN_SPACING_M = 25.0

    /**
     * Show locally-synthesized turns right away. These are deliberately never cached, so every
     * launch re-fetches from the backend; the cache is only consulted if that fetch fails.
     */
    fun generate(route: List<LatLng>): List<CarManeuver> {
        if (route.size < 2) return emptyList()
        val maneuvers = ArrayList<CarManeuver>()
        maneuvers.add(CarManeuver(Maneuver.TYPE_DEPART, "Head out", 0.0))
        var cumulative = 0.0
        var lastTurnAt = 0.0
        for (i in 1 until route.size - 1) {
            cumulative += SpatialHelper.distanceMeters(route[i - 1], route[i])
            val delta =
                    normalize(
                            SpatialHelper.bearingDegrees(route[i], route[i + 1]) -
                                    SpatialHelper.bearingDegrees(route[i - 1], route[i])
                    )
            val magnitude = abs(delta)
            if (magnitude < MIN_TURN_DEG) continue
            if (cumulative - lastTurnAt < MIN_SPACING_M) continue
            val right = delta > 0 && magnitude < BACK_ON_ITSELF_MIN_DEG
            maneuvers.add(
                    CarManeuver(maneuverType(magnitude, right), cue(magnitude, right), cumulative)
            )
            lastTurnAt = cumulative
        }
        cumulative += SpatialHelper.distanceMeters(route[route.size - 2], route[route.size - 1])
        maneuvers.add(CarManeuver(Maneuver.TYPE_DESTINATION, "Arrive at destination", cumulative))
        return maneuvers
    }

    private fun maneuverType(magnitude: Double, right: Boolean): Int =
            when {
                magnitude < SLIGHT_MAX_DEG ->
                        if (right) Maneuver.TYPE_TURN_SLIGHT_RIGHT
                        else Maneuver.TYPE_TURN_SLIGHT_LEFT
                magnitude < NORMAL_MAX_DEG ->
                        if (right) Maneuver.TYPE_TURN_NORMAL_RIGHT
                        else Maneuver.TYPE_TURN_NORMAL_LEFT
                magnitude < SHARP_MAX_DEG ->
                        if (right) Maneuver.TYPE_TURN_SHARP_RIGHT else Maneuver.TYPE_TURN_SHARP_LEFT
                else -> if (right) Maneuver.TYPE_U_TURN_RIGHT else Maneuver.TYPE_U_TURN_LEFT
            }

    private fun cue(magnitude: Double, right: Boolean): String =
            when {
                magnitude < SLIGHT_MAX_DEG -> if (right) "Slight right" else "Slight left"
                magnitude < SHARP_MAX_DEG -> if (right) "Turn right" else "Turn left"
                else -> "Make a U-turn"
            }

    /** Wrap a bearing difference into [-180, 180]; positive is a right turn. */
    private fun normalize(angle: Double): Double = ((angle + 540) % 360) - 180
}
