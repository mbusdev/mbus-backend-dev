import * as process from "node:process";
import axios from 'axios';
import dotenv from "dotenv";
import * as z from 'zod';
import * as bustime from './bustimeCommon';

dotenv.config();

const API_KEY = process.env.MBUS_API_KEY;
const BASE_URL = process.env.MBUS_URL || 'https://mbus.ltp.umich.edu/bustime/api/v3/';

const client = axios.create({
    baseURL: BASE_URL,
    params: { key: API_KEY, format: 'json' }
});

/** Fetches vehicle positions for the given routes. */
export async function fetchVehicles(routes: string[]): Promise<bustime.Vehicle[] | null> {
    const chunks = [];
    for (let i = 0; i < routes.length; i += 10) chunks.push(routes.slice(i, i + 10));

    const promises = chunks.map(async chunk => {
        try {
            const res = await client.get('/getvehicles', {
                params: { requestType: 'getvehicles', rt: chunk.join(',') },
            });
            const data = bustime.GetVehicleResponseSchema.parse(res.data);
            return data['bustime-response'].vehicle ?? [];
        } catch (e) {
            console.warn('Fetch vehicles failed', e);
            return null;
        }
    });
    const results = await Promise.all(promises);
    if (results.some(r => r === null)) return null;
    //now that there might be null you have to use
    //flatmap to account for it, despite the fact that if 
    //there has been a null we have already returned
    return results.flatMap(r => r ?? []);
}

/** Fetches all available routes. */
export async function fetchRoutes(): Promise<bustime.Route[] | null> {
    try {
        const res = await client.get('/getroutes', { params: { requestType: 'getroutes' } });
        const data = bustime.GetRoutesResponseSchema.parse(res.data);
        return data['bustime-response'].routes;
    } catch (e) {
        console.error("Fetch Routes failed", e);
        return null;
    }
}

/** Fetches route patterns (path points) for a specific route. */
export async function fetchPatterns(rt: string): Promise<bustime.Pattern[] | null> {
    try {
        const res = await client.get('/getpatterns', {
            params: { requestType: 'getpatterns', rt: rt, rtpidatafeed: 'bustime' }
        });
        const resData = res.data['bustime-response']?.ptr as unknown;
        const patterns = z.array(bustime.PatternSchema).parse(resData);
        return patterns;
    } catch (e) {
        console.error("Fetch Patterns failed", e);
        return null;
    }
}

/** Fetches predictions for multiple stop IDs. */
export async function fetchPredictions(stopIds: string[], routes: string[]): Promise<Array<bustime.GetPredictionsResponse | null>> {
    const chunks = [];
    for (let i = 0; i < stopIds.length; i += 10) chunks.push(stopIds.slice(i, i + 10));

    const promises = chunks.map(async chunk => {
        try {
            const res = await client.get<unknown>('/getpredictions', {
                params: {
                    requestType: 'getpredictions',
                    stpid: chunk.join(','),
                    rt: routes.join(','),
                    tmres: 's',
                    unixTime: true,
                }
            });
            return bustime.GetPredictionsResponseSchema.parse(res.data);
        } catch (e) {
            console.warn("/getpredictions call failed:", e);
            return null;
        }
    });

    return Promise.all(promises);
}