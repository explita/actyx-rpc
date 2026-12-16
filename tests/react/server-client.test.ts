/**
 * Server Client (RSC / Hydration Prefetch) Tests
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import {
  createServerClient,
  QueryClient,
} from "../../packages/react/src/server/index.js";

describe("React: createServerClient (./server)", () => {
  const mockRouter = {
    student: {
      getAll: async (input?: { q?: string; cursor?: number }) =>
        [{ items: [input?.q ?? "all"], nextCursor: 2 }, null] as const,
      getOne: async (id: string) => [{ id, name: "Ada" }, null] as const,
    },
  };

  it("returns undefined for .then, symbols, and unknown keys while forwarding calls", async () => {
    const app = createServerClient(mockRouter);

    expect((app as any).then).toBeUndefined();
    expect((app.student as any).then).toBeUndefined();
    expect((app.student.getOne as any).then).toBeUndefined();
    expect((app as any)[Symbol.toStringTag]).toBeUndefined();
    expect((app as any).missingNamespace).toBeUndefined();

    expect(() => (app.student as any)()).toThrow(
      /Cannot invoke router namespace "student"/,
    );

    const direct = await app.student.getOne("42");
    expect(direct).toEqual([{ id: "42", name: "Ada" }, null]);
  });

  it("builds aligned keys and prefetches regular & infinite queries", async () => {
    const app = createServerClient(mockRouter);
    const qc = new QueryClient();

    expect(app.student.getAll.getQueryKey(undefined, { q: "ada" })).toEqual([
      "student",
      "getAll",
      { q: "ada" },
    ]);
    expect(app.student.getAll.getQueryKey({ queryKey: ["custom"] })).toEqual([
      "student",
      "getAll",
      "custom",
    ]);

    await app.student.getAll.prefetch({ client: qc }, { q: "ada" });
    await app.student.getAll.prefetchInfinite(
      { client: qc, initialPageParam: 1 },
      { q: "inf" },
    );
    await app.student.getAll.prefetchInfinite(
      { client: qc, queryKey: ["customInf"], initialPageParam: 0 },
      { q: "c" },
    );

    const state = qc.dehydrate();
    const keys = state.queries.map((q) => q.queryKey).sort();
    expect(keys).toEqual([
      "student|getAll|customInf",
      'student|getAll|{"q":"ada"}',
      'student|getAll|{"q":"inf"}|infinite',
    ]);

    const infEntry = state.queries.find(
      (q) => q.queryKey === 'student|getAll|{"q":"inf"}|infinite',
    );
    expect(infEntry?.data).toEqual({
      pages: [{ items: ["inf"], nextCursor: 2 }],
      pageParams: [1],
    });
  });
});
