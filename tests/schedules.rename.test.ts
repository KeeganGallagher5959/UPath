import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { PATCH } from "@/app/api/schedules/[scheduleId]/route";
import { mockSupabase, user } from "./mockDb";

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));
afterEach(() => {
  jest.resetAllMocks();
});

const ctx = { params: Promise.resolve({ scheduleId: "s1" }) };
const request = (body: string) =>
  new Request("http://localhost/api/schedules/s1", { method: "PATCH", body });

const calendar = `BEGIN:VCALENDAR
X-WR-CALNAME:Old name
BEGIN:VEVENT
UID:class-1
DTSTART:20260909T101000
DURATION:PT0H50M
SUMMARY:Class
END:VEVENT
END:VCALENDAR`;

describe("PATCH /api/schedules/:scheduleId", () => {
  it("returns 401 when signed out", async () => {
    const { selectMock, updateMock } = mockSupabase(null);

    const response = await PATCH(request('{"name":"Spring"}'), ctx);

    expect(response.status).toBe(401);
    expect(selectMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", "{}"],
    ["blank", '{"name":"   "}'],
    ["too long", JSON.stringify({ name: "x".repeat(101) })],
    ["invalid JSON", "not-json"],
  ])("returns 400 for a %s name without querying the schedule", async (_label, body) => {
    const { selectMock, updateMock } = mockSupabase(user);

    const response = await PATCH(request(body), ctx);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "name required (max 100 chars)" });
    expect(selectMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the schedule does not exist", async () => {
    const { updateMock } = mockSupabase(user, {
      select: { data: null, error: null },
    });

    const response = await PATCH(request('{"name":"Spring"}'), ctx);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Schedule not found" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("updates the schedule name and the calendar name in its ICS", async () => {
    const { updateMock, eqMock } = mockSupabase(user, {
      select: { data: { ics: calendar }, error: null },
      update: { data: { id: "s1", name: "Spring 2027" }, error: null },
    });

    const response = await PATCH(request('{"name":"  Spring\\n2027  "}'), ctx);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      schedule: { id: "s1", name: "Spring 2027" },
    });
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Spring 2027",
        ics: expect.stringContaining("X-WR-CALNAME:Spring 2027"),
      }),
    );
    expect(eqMock.mock.calls).toContainEqual(["id", "s1"]);
  });

  it("renames a schedule without ICS content", async () => {
    const { updateMock } = mockSupabase(user, {
      select: { data: { ics: null }, error: null },
      update: { data: { id: "s1", name: "Spring" }, error: null },
    });

    const response = await PATCH(request('{"name":"Spring"}'), ctx);

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith({ name: "Spring" });
  });

  it("returns 400 when the database update fails", async () => {
    mockSupabase(user, {
      select: { data: { ics: calendar }, error: null },
      update: { data: null, error: { message: "write failed" } },
    });

    const response = await PATCH(request('{"name":"Spring"}'), ctx);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Could not rename" });
  });

  it("returns 404 when the schedule disappears before the update completes", async () => {
    mockSupabase(user, {
      select: { data: { ics: calendar }, error: null },
      update: { data: null, error: null },
    });

    const response = await PATCH(request('{"name":"Spring"}'), ctx);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Schedule not found" });
  });
});
