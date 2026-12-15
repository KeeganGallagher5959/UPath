import { describe, expect, it, jest } from "@jest/globals";
import {
    fetchRoute,
    hasMissed,
    inCampus,
    isNearLine,
    metersBetween,
    minutesOfDay,
    nextLivePosition,
    startMode,
} from "@/lib/routing";
import {
    lookupBuilding,
    normalizeName,
    sameBuilding,
    walkMinutesBetween,
} from "@/lib/buildings";

const ILC = { lng: -72.5259, lat: 42.391 };
const ISENBERG = { lng: -72.5249, lat: 42.3868 };
const MORRILL = { lng: -72.5252, lat: 42.3916 };


function routeResponse(coordinates: [number, number][], duration: number) {
    return new Response(JSON.stringify({
        route: {
            coordinates,
            duration_s: duration,
            legs: [{ duration_s: duration }],
        },
    }), { status: 200 });
}


function mockRoutingServer(durations: number[]) {
    const fetchMock = jest.fn<typeof fetch>();
    for (const duration of durations) {
        fetchMock.mockResolvedValueOnce(routeResponse([[0, 0], [1, 1]], duration));
    }
    global.fetch = fetchMock;
    return { fetchMock };
}

describe("Routing transport modes", () => {
    it("starts the map on bike when the user saved bike", () => {
        expect(startMode("bike")).toBe("bike");
    });

    it("starts the map on car when the user saved car", () => {
        expect(startMode("car")).toBe("car");
    });

    it("starts the map on walk when the user saved foot", () => {
        expect(startMode("foot")).toBe("foot");
    });

    it("starts the map on walk when the profile has no mode", () => {
        expect(startMode(undefined)).toBe("foot");
    });

    it("asks the walking road network for every leg", async () => {
        const { fetchMock } = mockRoutingServer([60, 60]);

        await fetchRoute([ILC, ISENBERG, MORRILL], "foot");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ mode: "foot" });
    });

    it("asks the bike road network for every leg", async () => {
        const { fetchMock } = mockRoutingServer([60, 60]);

        await fetchRoute([ILC, ISENBERG, MORRILL], "bike");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ mode: "bike" });
    });

    it("asks the car road network for every leg", async () => {
        const { fetchMock } = mockRoutingServer([60, 60]);

        await fetchRoute([ILC, ISENBERG, MORRILL], "car");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ mode: "car" });
    });

    it("adds up the travel time of every leg", async () => {
        mockRoutingServer([143.5]);

        const route = await fetchRoute([ILC, ISENBERG, MORRILL], "bike");

        expect(route.duration_s).toBe(143.5);
    });
});

describe("Time helpers", () => {
    it.each([
        ["09:05", 545],
        ["9:05", 545],
        ["0:00", 0],
        ["23:59", 1439],
        [null, null],
        ["", null],
        ["9", null],
        ["24:00", null],
        ["12:60", null],
        ["-1:30", null],
    ])("parses %p as minutes since midnight", (value, expected) => {
        expect(minutesOfDay(value)).toBe(expected);
    });

    it("treats a class as missed only after the grace period", () => {
        expect(hasMissed("10:00", 10 * 60 + 20)).toBe(false);
        expect(hasMissed("10:00", 10 * 60 + 21)).toBe(true);
        expect(hasMissed("invalid", 12 * 60)).toBe(false);
    });
});

describe("Campus and geometry helpers", () => {
    it("normalizes names and looks up known buildings", () => {
        expect(normalizeName("  ILC S131!! ")).toBe("ilc s131");
        expect(normalizeName("")).toBe("");
        expect(lookupBuilding("Integrated Learning Center N101")?.label).toBe("ILC");
        expect(lookupBuilding("  ")?.label).toBeUndefined();
        expect(lookupBuilding("Unknown Hall")).toBeNull();
        expect(sameBuilding("", "")).toBe(false);
    });

    it("estimates a minimum walking duration", () => {
        expect(walkMinutesBetween(ILC, ILC)).toBe(3);
        expect(walkMinutesBetween(ILC, ISENBERG)).toBeGreaterThanOrEqual(3);
    });

    it("recognizes different location strings for the same building", () => {
        expect(sameBuilding("ILC S131", "Integrated Learning Center N101")).toBe(true);
        expect(sameBuilding("LGRT 201", "Morrill 101")).toBe(false);
    });

    it("includes campus boundary points and excludes nearby points outside it", () => {
        expect(inCampus({ lng: -72.56, lat: 42.36 })).toBe(true);
        expect(inCampus({ lng: -72.48, lat: 42.42 })).toBe(true);
        expect(inCampus({ lng: -72.57, lat: 42.39 })).toBe(false);
        expect(inCampus({ lng: -72.52, lat: 42.43 })).toBe(false);
    });

    it("calculates identical and one-degree haversine distances", () => {
        expect(metersBetween(ILC, ILC)).toBe(0);
        expect(metersBetween(
            { lng: -72.525, lat: 42.390 },
            { lng: -72.525, lat: 42.391 }
        )).toBeCloseTo(111.2, 0);
    });

    it("detects points near a route vertex or segment", () => {
        const line: [number, number][] = [[-72.526, 42.390], [-72.524, 42.390]];
        expect(isNearLine({ lng: -72.525, lat: 42.390 }, line, 100)).toBe(true);
        expect(isNearLine({ lng: -72.525, lat: 42.391 }, line, 100)).toBe(false);
        expect(isNearLine({ lng: -72.525, lat: 42.390 }, [], 100)).toBe(false);
        expect(isNearLine({ lng: -72.525, lat: 42.390 }, line, -1)).toBe(false);
    });

    it("checks a single route vertex and repeated route vertices", () => {
        const vertex: [number, number][] = [[-72.525, 42.390]];
        expect(isNearLine({ lng: -72.525, lat: 42.390 }, vertex, 100)).toBe(true);
        expect(isNearLine({ lng: -72.52, lat: 42.390 }, vertex, 100)).toBe(false);

        const repeated: [number, number][] = [[-72.525, 42.390], [-72.525, 42.390]];
        expect(isNearLine({ lng: -72.525, lat: 42.390 }, repeated, 100)).toBe(true);
        expect(isNearLine({ lng: -72.52, lat: 42.390 }, repeated, 100)).toBe(false);
    });
});

describe("Live position filtering", () => {
    const routeLine: [number, number][] = [[-72.526, 42.390], [-72.524, 42.390]];
    const previous = { lng: -72.525, lat: 42.390 };

    it("keeps the previous position outside campus or before the first reading", () => {
        expect(nextLivePosition(previous, { lng: -72.57, lat: 42.39, accuracy: 10 }, routeLine)).toBe(previous);
        expect(nextLivePosition(null, { lng: -72.525, lat: 42.390, accuracy: 10 }, routeLine))
            .toEqual({ lng: -72.525, lat: 42.390 });
    });

    it("rejects inaccurate readings and readings below the minimum movement", () => {
        expect(nextLivePosition(previous, { lng: -72.524, lat: 42.390, accuracy: 51 }, routeLine)).toBe(previous);
        expect(nextLivePosition(previous, { lng: -72.5251, lat: 42.390, accuracy: 10 }, routeLine)).toBe(previous);
    });

    it("accepts valid off-route and rejects valid on-route position changes", () => {
        expect(nextLivePosition(previous, { lng: -72.51, lat: 42.390, accuracy: 10 }, routeLine))
            .toEqual({ lng: -72.51, lat: 42.390 });
        expect(nextLivePosition(previous, { lng: -72.5245, lat: 42.390, accuracy: 10 }, routeLine))
            .toBe(previous);
    });
});

describe("Route response handling", () => {
    it("handles malformed JSON in a failed routing response", async () => {
        global.fetch = jest.fn(async () => new Response("not json", {
            status: 503,
            headers: { "Content-Type": "application/json" },
        })) as unknown as typeof fetch;

        await expect(fetchRoute([ILC, ISENBERG], "foot"))
            .rejects.toThrow("Routing failed: 503");
    });

    it("handles malformed JSON in a successful routing response", async () => {
        global.fetch = jest.fn(async () => new Response("not json", {
            status: 200,
        })) as unknown as typeof fetch;

        await expect(fetchRoute([ILC, ISENBERG], "bike"))
            .rejects.toThrow("No route returned");
    });

    it("rejects a non-successful routing response", async () => {
        global.fetch = jest.fn(async () => new Response(
            JSON.stringify({ error: "Directions failed for wheelchair: 502" }),
            { status: 502, headers: { "Content-Type": "application/json" } },
        )) as unknown as typeof fetch;

        await expect(fetchRoute([ILC, ISENBERG], "foot"))
            .rejects.toThrow("Routing failed: 502: Directions failed for wheelchair: 502");
    });

    it("rejects a successful response with no usable coordinates", async () => {
        global.fetch = jest.fn(async () => new Response(
            JSON.stringify({ route: { coordinates: [[-72.525, 42.390]], duration_s: 60, legs: [] } }),
            { status: 200 }
        )) as unknown as typeof fetch;

        await expect(fetchRoute([ILC, ISENBERG], "bike"))
            .rejects.toThrow("No route returned");
    });

    it("clamps malformed leg durations and rounds each leg to at least one minute", async () => {
        global.fetch = jest.fn(async () => new Response(
            JSON.stringify({
                route: {
                    coordinates: [[-72.525, 42.390], [-72.524, 42.390]],
                    duration_s: "not-a-number",
                    legs: [{ duration_s: 20 }, { duration_s: -5 }],
                },
            }),
            { status: 200 }
        )) as unknown as typeof fetch;

        const route = await fetchRoute([ILC, ISENBERG], "car");
        expect(route.duration_s).toBe(0);
        expect(route.legs).toEqual([{ minutes: 1 }, { minutes: 1 }]);
    });

    it("sends all stops and the selected mode in one request", async () => {
        const { fetchMock } = mockRoutingServer([60]);
        await fetchRoute([ILC, ISENBERG, MORRILL], "bike");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe("/api/routes");
        expect(options).toMatchObject({
            method: "POST",
            headers: { "Content-Type": "application/json" },
        });
        expect(JSON.parse(String(options?.body))).toEqual({
            stops: [
                { lng: ILC.lng, lat: ILC.lat },
                { lng: ISENBERG.lng, lat: ISENBERG.lat },
                { lng: MORRILL.lng, lat: MORRILL.lat },
            ],
            mode: "bike",
        });
    });
});