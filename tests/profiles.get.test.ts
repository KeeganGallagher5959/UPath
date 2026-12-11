import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { GET } from "@/app/api/profiles/route";
import { createClient } from "@/lib/supabase/server";

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
}));

afterEach(() => {
  jest.resetAllMocks();
});

const user = { id: "user-123", email: "student@umass.edu" };
const profile = {
  id: "user-123",
  username: "alex",
  theme: "dark",
  mode: "bus",
  access: false,
  push_notifications: true,
  class_alerts: false,
};
const columns = "id, username, theme, mode, access, push_notifications, class_alerts";

function mockSupabase(
  authenticatedUser: typeof user | null,
  result: { data: unknown; error: { message: string } | null },
) {
  const query = {
    select: jest.fn((columns: string) => {
      void columns;
      return query;
    }),
    eq: jest.fn((column: string, value: string) => {
      void column;
      void value;
      return query;
    }),
    single: jest.fn(async () => result),
  };
  const from = jest.fn((table: string) => {
    void table;
    return query;
  });
  const getUser = jest.fn(async () => ({ data: { user: authenticatedUser } }));

  jest.mocked(createClient).mockResolvedValue({
    auth: { getUser },
    from,
  } as unknown as Awaited<ReturnType<typeof createClient>>);

  return { from, getUser, query };
}

describe("GET /api/profiles", () => {
  it("returns 401 without querying the profile when signed out", async () => {
    const { from, getUser } = mockSupabase(null, { data: null, error: null });

    const response = await GET();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Not logged in" });
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();
  });

  it("returns the authenticated user's profile and email", async () => {
    const { from, query } = mockSupabase(user, { data: profile, error: null });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      profile: { ...profile, email: user.email },
    });
    expect(from).toHaveBeenCalledWith("profiles");
    expect(query.select).toHaveBeenCalledWith(columns);
    expect(query.eq).toHaveBeenCalledWith("id", user.id);
    expect(query.single).toHaveBeenCalledTimes(1);
  });

  it("returns the database error when the profile lookup fails", async () => {
    mockSupabase(user, {
      data: null,
      error: { message: "profile lookup failed" },
    });

    const response = await GET();

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "profile lookup failed" });
  });
});
