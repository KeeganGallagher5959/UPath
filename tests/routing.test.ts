import { describe, expect, it, jest } from "@jest/globals";
import { fetchRoute, routingBase, startMode } from "@/lib/routing";

const ROUTING_URL = "https://routing.openstreetmap.de";

const ILC = { lng: -72.5259, lat: 42.391 };
const ISENBERG = { lng: -72.5249, lat: 42.3868 };
const MORRILL = { lng: -72.5252, lat: 42.3916 };


function routeResponse(coordinates: [number, number][], duration: number) {
    return new Response(JSON.stringify({ code: "Ok", routes: [{ duration, geometry: { coordinates } }] }));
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
    it("uses the walking road network for foot", () => {
        expect(routingBase("foot")).toBe(`${ROUTING_URL}/routed-foot/route/v1/driving`);
    });

    it("uses the bike road network for bike", () => {
        expect(routingBase("bike")).toBe(`${ROUTING_URL}/routed-bike/route/v1/driving`);
    });

    it("uses the car road network for car", () => {
        expect(routingBase("car")).toBe(`${ROUTING_URL}/routed-car/route/v1/driving`);
    });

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

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[0][0])).toContain("/routed-foot/");
        expect(String(fetchMock.mock.calls[1][0])).toContain("/routed-foot/");
    });

    it("asks the bike road network for every leg", async () => {
        const { fetchMock } = mockRoutingServer([60, 60]);

        await fetchRoute([ILC, ISENBERG, MORRILL], "bike");

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[0][0])).toContain("/routed-bike/");
        expect(String(fetchMock.mock.calls[1][0])).toContain("/routed-bike/");
    });

    it("asks the car road network for every leg", async () => {
        const { fetchMock } = mockRoutingServer([60, 60]);

        await fetchRoute([ILC, ISENBERG, MORRILL], "car");

        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[0][0])).toContain("/routed-car/");
        expect(String(fetchMock.mock.calls[1][0])).toContain("/routed-car/");
    });

    it("adds up the travel time of every leg", async () => {
        mockRoutingServer([143.5, 64]);

        const route = await fetchRoute([ILC, ISENBERG, MORRILL], "bike");

        expect(route.duration_s).toBe(207.5);
    });
});