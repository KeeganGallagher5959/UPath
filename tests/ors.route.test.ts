import { geocode, geocodeFuzzy, route } from "@/lib/ors";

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

describe("ORS geocoding", () => {
  it("geocodes a campus place name", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      features: [{
        geometry: { coordinates: [-72.5255, 42.3909] },
        properties: { label: "ILC, Amherst, Massachusetts" },
      }],
    }), { status: 200 }));

    await expect(geocode("ILC")).resolves.toEqual({
      lat: 42.3909,
      long: -72.5255,
      address: "ILC, Amherst, Massachusetts",
    });
  });

  it("returns null when geocoding has no match", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ features: [] }),
      { status: 200 },
    ));

    await expect(geocode("not a place")).resolves.toBeNull();
  });

  it("throws for a geocoding failure", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));

    await expect(geocode("ILC")).rejects.toThrow("Geocode failed: 429");
  });

  it("throws when the ORS API key is missing", async () => {
    delete process.env.ORS_API_KEY;
    await expect(geocode("ILC")).rejects.toThrow("ORS_API_KEY is not set");
  });

  it("tries progressively shorter fuzzy geocoding queries", async () => {
    process.env.ORS_API_KEY = "test-key";
    const fetchMock = jest.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ features: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        features: [{
          geometry: { coordinates: [-72.5249, 42.3868] },
          properties: { label: "Isenberg School" },
        }],
      }), { status: 200 }));

    global.fetch = fetchMock;

    await expect(geocodeFuzzy("Isenberg School")).resolves.toEqual({
      lat: 42.3868,
      long: -72.5249,
      address: "Isenberg School",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when fuzzy geocoding has no match", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ features: [] }), { status: 200 }),
    );

    await expect(geocodeFuzzy("Unknown Building")).resolves.toBeNull();
  });
});

describe("ORS directions", () => {
  it.each([
    ["bike", "/cycling-regular/geojson"],
    ["car", "/driving-car/geojson"],
    ["bus", "/foot-walking/geojson"],
  ])("uses the %s routing profile", async (mode, profilePath) => {
    process.env.ORS_API_KEY = "test-key";
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      features: [{
        geometry: { coordinates: [[-72.5255, 42.3909], [-72.525, 42.391]] },
        properties: {
          summary: { duration: 300, distance: 250 },
          segments: [{ duration: 300, distance: 250 }],
        },
      }],
    }), { status: 200 }));
    global.fetch = fetchMock;

    await expect(route([
      { lat: 42.3909, long: -72.5255 },
      { lat: 42.391, long: -72.525 },
    ], mode)).resolves.toMatchObject({
      duration_s: 300,
      distance_m: 250,
      legs: [{ duration_s: 300, distance_m: 250 }],
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain(profilePath);
  });

  it("throws the last route error after all candidates fail", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>().mockResolvedValue(
      new Response("unavailable", { status: 503 }),
    );

    await expect(route([
      { lat: 42.3909, long: -72.5255 },
      { lat: 42.391, long: -72.525 },
    ], "foot", true)).rejects.toThrow(
      "Directions failed for foot-walking: 503",
    );
  });

  it("continues after a candidate returns no feature", async () => {
    process.env.ORS_API_KEY = "test-key";
    global.fetch = jest.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ features: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        features: [{
          geometry: { coordinates: [[-72.5255, 42.3909]] },
          properties: {
            summary: {},
            segments: [{}],
          },
        }],
      }), { status: 200 }));

    await expect(route([
      { lat: 42.3909, long: -72.5255 },
      { lat: 42.391, long: -72.525 },
    ], "foot", true)).resolves.toMatchObject({
      duration_s: 0,
      distance_m: 0,
      legs: [{ duration_s: 0, distance_m: 0 }],
    });
  });
});
