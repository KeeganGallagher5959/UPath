import { describe, expect, it } from "@jest/globals";
import { MAX_ACCURACY_M, metersBetween, nextLivePosition } from "@/lib/routing";

const LAT = 42.391;
const ROUTE: [number, number][] = [[-72.5259, LAT], [-72.5159, LAT]];
const START = { lng: -72.5249, lat: LAT };
const reading = (lng: number, lat: number, accuracy = 10) => ({ lng, lat, accuracy });

describe("Live position tracking", () => {
    it("uses the very first reading, even if it is rough", () => {
        expect(nextLivePosition(null, reading(START.lng, START.lat, 500), ROUTE)).toEqual(START);
    });

    it("ignores readings outside campus", () => {
        expect(nextLivePosition(null, reading(-72.0, 42.0), ROUTE)).toBeNull();
        expect(nextLivePosition(START, reading(-72.0, 42.0), ROUTE)).toBe(START);
    });

    it("ignores inaccurate readings after the first one", () => {
        const far = reading(START.lng, LAT + 0.005, MAX_ACCURACY_M + 1);
        expect(nextLivePosition(START, far, ROUTE)).toBe(START);
    });

    it("ignores small GPS jitter", () => {
        const jitter = reading(START.lng, LAT + 0.0002);
        expect(metersBetween(START, jitter)).toBeLessThan(30);
        expect(nextLivePosition(START, jitter, ROUTE)).toBe(START);
    });

    it("keeps the current route while the user walks along it", () => {
        const along = reading(-72.5209, LAT);
        expect(nextLivePosition(START, along, ROUTE)).toBe(START);
    });

    it("reroutes when the user leaves the route", () => {
        const off = reading(-72.5209, LAT + 0.001);
        expect(nextLivePosition(START, off, ROUTE)).toEqual({ lng: -72.5209, lat: LAT + 0.001 });
    });
});