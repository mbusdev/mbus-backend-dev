import z from "zod";

// ========== patterns & bus lines =========

const PatternPtSchema = z.object({
    seq: z.int(),
    typ: z.string(),
    stpid: z.optional(z.string()),
    stpnm: z.optional(z.string()),
    pdist: z.optional(z.number()),
    lat: z.number(),
    lon: z.number(),
}).meta({ id: 'PatternPt' });

export const PatternSchema = z.object({
    pid: z.int(),
    ln: z.number(),
    rtdir: z.string(),
    pt: z.array(PatternPtSchema),
    dtrid: z.optional(z.string()),
    dtrpt: z.optional(z.array(PatternPtSchema)),
}).meta({ id: 'Pattern' });
export type Pattern = z.infer<typeof PatternSchema>

export const LatLonSchema = z.object({ lat: z.number(), lon: z.number() }).meta({ id: 'LatLon' });
export type LatLon = z.infer<typeof LatLonSchema>;

export const BusStopSchema = z.object({
    id: z.string(),
    name: z.string(),
    location: LatLonSchema,
    routeId: z.string(),
    rotation: z.number(),
    isRide: z.boolean(),
}).meta({ id: 'BusStop' });
export type BusStop = z.infer<typeof BusStopSchema>;

export function makeBusStop(
    { id, name, lat, lon }: { id?: string, name?: string, lat?: number, lon?: number },
    routeId: string, rotation: number, isRide: boolean
): BusStop {
    return {
        id: id ?? '',
        name: name ? normalizeStopName(name) : '',
        location: { lat: lat ?? 0, lon: lon ?? 0 },
        routeId, rotation, isRide,
    };
}

/** doesn't include color or image url, which are still handled by the frontend */
export const BusRouteLineSchema = z.object({
    routeId: z.string(),
    routeDirection: z.string(),
    points: z.array(LatLonSchema),
    stops: z.array(z.object({ index: z.int(), stop: BusStopSchema })),
}).meta({ id: 'BusRouteLine' });
export type BusRouteLine = z.infer<typeof BusRouteLineSchema>;

export function makeBusRouteLines(rt: string, pattern: Pattern, isRide: boolean): BusRouteLine[] {

    const process = (pointList: Pattern['pt']): {
        points: BusRouteLine['points'],
        stops: BusRouteLine['stops']
    } => {
        const points = [];
        const stops = [];
        for (let i = 0; i < pointList.length; i++) {
            const point = pointList[i];
            points.push({ lat: point.lat, lon: point.lon });
            if (point.typ === 'S') {
                // get rotation of stop
                const stopRotation = routeStopRotation(pointList, i);
                stops.push({
                    index: i,
                    stop : makeBusStop(
                        { id: point.stpid, name: point.stpnm, lat: point.lat, lon: point.lon },
                        rt, stopRotation, isRide
                    )
                });
            }
        }
        return { points, stops };
    }
    
    const lines: BusRouteLine[] = [];
    {
        const { points, stops } = process(pattern.pt);
        lines.push({ routeId: rt, points, stops, routeDirection: pattern.rtdir });
    }

    // if we wanted to show orignal routes again:
    // if (pattern.dtrpt) {
    //     const { points, stops } = process(pattern.dtrpt);
    //     lines.push({ routeId: rt, points, stops, routeDirection: pattern.rtdir });
    // }

    return lines;
}

function routeStopRotation(points: BusRouteLine['points'], stopIndex: number) {
    if (points.length <= 6) {
        // If the route is super short, return 0 to avoid errors
        return 0;
    }

    const currentStop = points[stopIndex];

    const averageLocation = (points: BusRouteLine['points']): [number, number] => {
        const locations = points.length === 0 ? [currentStop] : points;
        // find sum of lat/lng and divide by the amount to get average
        const latitude = locations.reduce((sum, stop) => sum + stop.lat, 0) / locations.length;
        const longitude = locations.reduce((sum, stop) => sum + stop.lon, 0) / locations.length;
        return [latitude, longitude];
    }

    // deal with edge cases at start/end of list by reading next four or previous four points
    if (stopIndex >= points.length - 2) {
        const prevTwo = averageLocation(points.slice(stopIndex - 2, stopIndex));
        const prevFour = averageLocation(points.slice(stopIndex - 4, stopIndex - 2));
        return pointRotation(prevTwo[0], prevTwo[1], prevFour[0], prevFour[1]);
    } else if (stopIndex <= 2) {
        const nextTwo = averageLocation(points.slice(stopIndex + 1, stopIndex + 3));
        const nextFour = averageLocation(points.slice(stopIndex + 3, stopIndex + 5));
        return pointRotation(nextTwo[0], nextTwo[1], nextFour[0], nextFour[1]);
    }

    const stopsRange = 2;

    // get rotation from the average of the previous stopsRange stops to the average location of the next 3 stops
    const previousStops = points
        .slice(0, stopIndex)
        .reverse()
        .slice(0, stopsRange);
    const nextStops = points
        .slice(stopIndex + 1)
        .slice(0, stopsRange);

    const previous = averageLocation(previousStops);
    const next = averageLocation(nextStops);

    return pointRotation(previous[0], previous[1], next[0], next[1]);
}


/**
 * Function to calculate rotation angle between two geographical points
 * (used for bus stop icon orientation)
 *
 * Result is given as a heading (N = 0, +clockwise) in degrees
 */
export function pointRotation(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const dLat = lat2 - lat1;
    const dLon = lon2 - lon1;

    // Scale longitude by cos(lat) to correct for east-west distance
    const x = dLon * (Math.cos(lat1 * Math.PI / 180.0));
    const y = dLat;

    let angle = Math.atan2(x, y) * 180.0 / Math.PI;

    // Normalize to [0, 360)
    if (angle < 0) angle += 360;

    return angle;
}

// KEEP THIS IN SYNC WITH THE CORRESPONDING FUNCTION IN THE FRONTEND
function normalizeStopName(rawStopName: string): string {
    return rawStopName
        .replaceAll('%', '')
        .replaceAll(/\s+/g, ' ')
        .trim();
}

// ========= predictions ==========

// fields that were not present in practice are commented out
// might've missed a field given it happened with prdctdn (in response fields table but not the xml schema)...
export const PredictionSchema = z.object({
    tmstmp: z.string(),
    typ: z.string(),
    stpid: z.string(),
    stpnm: z.string(),
    vid: z.string(), // number in schema
    dstp: z.number(),
    rt: z.string(),
    rtdd: z.string(),
    rtdir: z.string(),
    des: z.string(),     
    prdtm: z.string(),
    dly: z.optional(z.boolean()),
    dyn: z.number(),
    tablockid: z.string(),
    tatripid: z.string(),
    origtatripno: z.string(),
    prdctdn: z.string(), // not in xml schema
    zone: z.string(),
    psgld: z.string(),
    // gtfsseq: z.string(),
    nbus: z.optional(z.string()),
    stst: z.optional(z.number()),
    stsd: z.optional(z.string()), // number? in schema
    // flagStop: z.number(),
}).meta({ id: 'Prediction' });
export type Prediction = z.infer<typeof PredictionSchema>;


export const VehicleSchema = z.looseObject({
    vid: z.string(),
    rt: z.string(),
    lat: z.string(),
    lon: z.string(),
    hdg: z.string()
    //there are 15 more fields, will have to decide
    //which are optional
}).meta({ id: 'Vehicle' })
export type Vehicle = z.infer<typeof VehicleSchema>;

export const RouteSchema = z.looseObject({
    rt: z.string(),
    rtnm: z.string(),
    rtclr: z.string()
}).meta({ id: 'Route' })
export type Route = z.infer<typeof RouteSchema>;

function bustimeResponseSchema<T extends z.ZodRawShape>(fields: T) {
    return z.object({
        'bustime-response': z.object({ ...fields, error: z.optional(z.unknown()) }),
    });
}

export const GetVehiclesResponseSchema = bustimeResponseSchema({
    vehicle: z.optional(z.array(VehicleSchema))
}).meta({ id: 'GetVehiclesResponse' });
export type GetVechiclesResponse = z.infer<typeof GetVehiclesResponseSchema>;

export const GetRoutesResponseSchema = bustimeResponseSchema({
    routes: z.array(RouteSchema)
}).meta({ id: 'GetRoutesResponse' });
export type GetRoutesResponse = z.infer<typeof GetRoutesResponseSchema>;

export const GetPredictionsResponseSchema = bustimeResponseSchema({
    prd: z.optional(z.array(PredictionSchema)),
}).meta({ id: 'GetPredictionsResponse' });
export type GetPredictionsResponse = z.infer<typeof GetPredictionsResponseSchema>;
