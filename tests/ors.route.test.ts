import { route } from "@/lib/ors";

describe("ORS wheelchair routing", () => {
  it("falls back to foot-walking when wheelchair routing fails", async () => {
    process.env.ORS_API_KEY = "test-key";
    const fetchMock = jest.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("wheelchair unavailable", { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        features: [{
          geometry: { coordinates: [[-72.5255, 42.3909], [-72.525, 42.391]] },
          properties: {
            summary: { duration: 120, distance: 80 },
            segments: [{ duration: 120, distance: 80 }],
          },
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    global.fetch = fetchMock;

    const result = await route(
      [{ lat: 42.3909, long: -72.5255 }, { lat: 42.391, long: -72.525 }],
      "foot",
      true,
    );

    expect(result.duration_s).toBe(120);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/wheelchair/geojson");
    expect(String(fetchMock.mock.calls[1][0])).toContain("/foot-walking/geojson");
  });
});
