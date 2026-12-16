import { describe, it, expect, vi } from "vitest";
import { createProcedure } from "../../packages/server/src/core/server.js";
import { zodResolver } from "../../packages/server/src/resolvers/zod/index.js";
import { z } from "zod";

describe("Infrastructure: Caching", () => {
  const procedure = createProcedure({
    inputMode: "form",
    createContext: () => ({ ok: true, ctx: { userId: "u1" } }),
  });

  it("should serve results from cache on repeated calls", async () => {
    let callCount = 0;
    const proc = procedure
      .name("cached-query")
      .cache({ key: () => "cached-query", ttl: 1000 })
      .query(async () => {
        callCount++;
        return "data";
      });

    await proc();
    await proc();
    const [result] = await proc();

    expect(callCount).toBe(1); // Only first call reached handler
    expect(result).toBe("data");
  });

  it("should invalidate cache correctly using tags", async () => {
    let value = 1;
    const getVal = procedure
      .name("get-with-tag")
      .cache({ key: () => "get-with-tag", tags: ["data-tag"], ttl: 10000 })
      .query(async () => value);

    const increment = procedure
      .invalidate({ tags: ["data-tag"] })
      .mutation(async () => {
        value++;
        return "ok";
      });

    await getVal(); // value is 1 (cached)
    await increment(); // value becomes 2, tag is invalidated
    const [result] = await getVal(); // Should reach handler and get 2

    expect(result).toBe(2);
  });

  it("should return raw data T from cache.remember without wrapper envelope", async () => {
    let callCount = 0;
    const proc = procedure.query(async ({ ctx }) => {
      const user = await ctx.cache.remember("remember-test-user", async () => {
        callCount++;
        return { id: "u-123", name: "Alice" };
      });
      return user;
    });

    const [first] = await proc();
    const [second] = await proc();

    expect(callCount).toBe(1);
    expect(first).toEqual({ id: "u-123", name: "Alice" });
    expect(second).toEqual({ id: "u-123", name: "Alice" });
    expect((first as any)?.metadata).toBeUndefined();
    expect((first as any)?.data).toBeUndefined();
  });

  it("should invalidate remember cache when tagged", async () => {
    let count = 0;
    const fetchCount = procedure.query(async ({ ctx }) => {
      return ctx.cache.remember(
        "tagged-remember",
        async () => ++count,
        { tags: ["tag:remember"] },
      );
    });

    const invalidateTag = procedure
      .invalidate({ tags: ["tag:remember"] })
      .mutation(async () => "invalidated");

    const [first] = await fetchCount();
    expect(first).toBe(1);

    const [second] = await fetchCount();
    expect(second).toBe(1);

    await invalidateTag();

    const [third] = await fetchCount();
    expect(third).toBe(2);
  });

  it("should pass (opts, ...args) to key and tags functions", async () => {
    let callCount = 0;
    const getItem = procedure
      .cache({
        ttl: 10000,
        key: ({ ctx }, itemId: string, variant: string) =>
          `item:${ctx.userId}:${itemId}:${variant}`,
        tags: (_opts, itemId: string) => [`item:${itemId}`],
      })
      .query(async (_opts, itemId: string, variant: string) => {
        callCount++;
        return `${itemId}-${variant}-${callCount}`;
      });

    const invalidateItem = procedure
      .invalidate({ tags: ["item:42"] })
      .mutation(async () => "ok");

    const [a1] = await getItem("42", "light");
    const [a2] = await getItem("42", "light");
    const [b1] = await getItem("42", "dark");

    expect(a1).toBe("42-light-1");
    expect(a2).toBe("42-light-1"); // Cache hit for ("42", "light")
    expect(b1).toBe("42-dark-2"); // Distinct key for ("42", "dark")

    await invalidateItem();
    const [a3] = await getItem("42", "light");
    expect(a3).toBe("42-light-3");
  });

  it("should support dynamic cache options factory and cache bypass on null/undefined", async () => {
    let callCount = 0;
    const proc = procedure
      .cache(({ ctx }, id: string, skipCache?: boolean) => {
        if (skipCache) return null;
        return {
          ttl: 10000,
          key: () => `dyn:${ctx.userId}:${id}`,
        };
      })
      .query(async (_opts, id: string, _skipCache?: boolean) => {
        callCount++;
        return `${id}:${callCount}`;
      });

    const [r1] = await proc("abc");
    const [r2] = await proc("abc");
    expect(r1).toBe("abc:1");
    expect(r2).toBe("abc:1");

    // Bypass cache when factory returns null
    const [r3] = await proc("abc", true);
    expect(r3).toBe("abc:2");
  });

  it("should infer args across factory, key, and tags when tuple generic P is provided", async () => {
    let callCount = 0;
    const proc = procedure
      .cache<[id: string, variant: "sm" | "lg"]>(({ ctx }, id) => ({
        ttl: 10000,
        key: (_o, kId, kVariant) => `typed:${ctx.userId}:${kId}:${kVariant}`,
        tags: (_o, tId) => [`typed:${tId}`],
      }))
      .query(async (_opts, id: string, variant: "sm" | "lg") => {
        callCount++;
        return `${id}:${variant}:${callCount}`;
      });

    const [a] = await proc("p1", "sm");
    const [b] = await proc("p1", "sm");
    expect(a).toBe("p1:sm:1");
    expect(b).toBe("p1:sm:1");
  });

  it("should pass (opts, ...args) and support dynamic factory in .invalidate()", async () => {
    let count = 0;
    const getItem = procedure
      .cache({
        ttl: 10000,
        key: ({ ctx }, id: string) => `inv:${ctx.userId}:${id}`,
        tags: (_o, id: string) => [`inv-tag:${id}`],
      })
      .query(async (_opts, id: string) => {
        count++;
        return `${id}-${count}`;
      });

    const updateWithArgs = procedure
      .invalidate({
        tags: (_o, id: string) => `inv-tag:${id}`,
      })
      .mutation(async (_opts, id: string) => `updated:${id}`);

    const updateDynamic = procedure
      .invalidate<[id: string, skip?: boolean]>(({ ctx }, id, skip) => {
        if (skip) return null;
        return {
          keys: () => `inv:${ctx.userId}:${id}`,
        };
      })
      .mutation(async (_opts, id: string, _skip?: boolean) => `dyn:${id}`);

    expect((await getItem("x1"))[0]).toBe("x1-1");
    expect((await getItem("x1"))[0]).toBe("x1-1");

    // Invalidate via (opts, ...args) in tags
    await updateWithArgs("x1");
    expect((await getItem("x1"))[0]).toBe("x1-2");

    // Dynamic invalidate returning null skips invalidation
    await updateDynamic("x1", true);
    expect((await getItem("x1"))[0]).toBe("x1-2");

    // Dynamic invalidate returning keys clears cache
    await updateDynamic("x1", false);
    expect((await getItem("x1"))[0]).toBe("x1-3");
  });
});

describe("Infrastructure: Rate Limiting", () => {
  it("should allow custom key generation for rate limiting", async () => {
    const procedure = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { ip: "1.2.3.4" } }),
    });

    const proc = procedure
      .rateLimit({
        limit: 1,
        window: "1m",
        key: ({ ctx }) => `limit:${ctx.ip}`,
      })
      .query(async () => "ok");

    await proc();
    const [_, error] = await proc();
    expect(error?.reason).toBe("RATE_LIMITED");
  });

  it("should support stacked .rateLimit() rules across different windows without collision", async () => {
    const procDef = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { userId: "u-stack" } }),
    });

    let execCount = 0;
    const sendOtp = procDef
      .rateLimit({ limit: 1, window: "100ms", message: "Cooldown active" })
      .rateLimit({ limit: 2, window: "1h", message: "Hourly limit reached" })
      .mutation(async () => {
        execCount++;
        return "sent";
      });

    // 1st call succeeds (cooldown 1/1, hourly 1/2)
    expect((await sendOtp())[0]).toBe("sent");

    // 2nd call hits 100ms cooldown immediately and does NOT burn hourly quota
    const [, err1] = await sendOtp();
    expect(err1?.reason).toBe("RATE_LIMITED");
    expect(err1?.message).toBe("Cooldown active");

    // Wait for 100ms cooldown to expire
    await new Promise((r) => setTimeout(r, 120));

    // 3rd call succeeds (hourly 2/2)
    expect((await sendOtp())[0]).toBe("sent");
    expect(execCount).toBe(2);

    // Wait for cooldown again, then 4th call hits 1h quota
    await new Promise((r) => setTimeout(r, 120));
    const [, err2] = await sendOtp();
    expect(err2?.reason).toBe("RATE_LIMITED");
    expect(err2?.message).toBe("Hourly limit reached");
  });

  it("should throw on static and dynamic stacked rate limit key collisions", async () => {
    const procDef = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { userId: "u-col" } }),
    });

    // Static collision: same normalized window (60000ms === "1m") without custom keys
    expect(() =>
      procDef
        .rateLimit({ limit: 5, window: "1m" })
        .rateLimit({ limit: 10, window: 60_000 }),
    ).toThrow(/collision/i);

    // Runtime collision: returns standard [null, error] tuple with RATE_LIMIT_KEY_COLLISION (no throw)
    const collidingProc = procDef
      .rateLimit({
        limit: 5,
        window: "1m",
        key: ({ ctx }) => `same:${ctx.userId}`,
      })
      .rateLimit({
        limit: 10,
        window: "1m",
        key: ({ ctx }) => `same:${ctx.userId}`,
      })
      .query(async () => "ok");

    const [colRes, colErr] = await collidingProc();
    expect(colRes).toBeNull();
    expect(colErr?.reason).toBe("RATE_LIMIT_KEY_COLLISION");
    expect(colErr?.statusCode).toBe(500);
    expect(colErr?.message).toMatch(/collision/i);
  });

  it("should support factory fn and positional ...args in .rateLimit()", async () => {
    const procDef = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { userId: "u-dyn" } }),
    });

    const proc = procDef
      .rateLimit<[bucket: string, bypass?: boolean]>(({ ctx }, bucket, bypass) => {
        if (bypass) return null;
        return {
          limit: 1,
          window: "1m",
          key: (_o, b) => `dyn:${ctx.userId}:${b}`,
        };
      })
      .query(async (_opts, bucket: string, _bypass?: boolean) => `ok:${bucket}`);

    expect((await proc("export"))[0]).toBe("ok:export");
    const [, blocked] = await proc("export");
    expect(blocked?.reason).toBe("RATE_LIMITED");

    // Different positional arg has its own bucket
    expect((await proc("import"))[0]).toBe("ok:import");

    // Returning null bypasses rate limiting
    expect((await proc("export", true))[0]).toBe("ok:export");
  });

  it("should pass (opts, req, options) to both .rateLimit() and .cache() in .webRoute()", async () => {
    const procDef = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { userId: "u-web" } }),
    });

    const seenRateLimitArgs: any[] = [];
    const seenCacheArgs: any[] = [];
    let execCount = 0;

    // 1. Schema-less .webRoute()
    const route = procDef
      .rateLimit((opts, ...args) => {
        seenRateLimitArgs.push({ opts, args });
        return {
          limit: 2,
          window: "1m",
          key: (_o, req: Request, routeCtx: any) =>
            `rl:${req.headers.get("x-key")}:${routeCtx?.params?.id}`,
        };
      })
      .cache((opts, ...args) => {
        seenCacheArgs.push({ opts, args });
        return {
          ttl: 5000,
          key: (_o, req: Request, routeCtx: any) =>
            `cache:${req.headers.get("x-key")}:${routeCtx?.params?.id}`,
        };
      })
      .webRoute(async ({ input }, _req, routeCtx) => {
        execCount++;
        return { id: routeCtx.params.id, query: input.query, count: execCount };
      });

    const req1 = new Request("http://localhost/items/42?q=abc", {
      headers: { "x-key": "tenant-a" },
    });
    const ctx1 = { params: { id: "42" } };

    const res1 = await route(req1, ctx1);
    expect(res1.status).toBe(200);
    expect(await res1.json()).toEqual({ id: "42", query: { q: "abc" }, count: 1 });

    // Both rateLimit and cache received (opts, req, options) — NOT (opts, input, req, options)
    expect(seenRateLimitArgs[0].args).toHaveLength(2);
    expect(seenRateLimitArgs[0].args[0]).toBe(req1);
    expect(seenRateLimitArgs[0].args[1]).toBe(ctx1);
    expect(seenRateLimitArgs[0].opts.ctx.req).toBe(req1);
    expect(seenRateLimitArgs[0].opts.ctx.context).toBe(ctx1);

    expect(seenCacheArgs[0].args).toHaveLength(2);
    expect(seenCacheArgs[0].args[0]).toBe(req1);
    expect(seenCacheArgs[0].args[1]).toBe(ctx1);

    // 2nd call hits cache and increments rate limit (2/2)
    const res2 = await route(req1, ctx1);
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ id: "42", query: { q: "abc" }, count: 1 });
    expect(execCount).toBe(1);

    // 3rd call hits rate limit (limit = 2)
    const res3 = await route(req1, ctx1);
    expect(res3.status).toBe(429);

    // 2. Schema-validated .webRoute()
    const seenValidatedRlArgs: any[] = [];
    const seenValidatedCacheArgs: any[] = [];
    const validatedRoute = procDef
      .input(zodResolver(z.object({ params: z.object({ id: z.string() }) })))
      .rateLimit((_opts, ...args) => {
        seenValidatedRlArgs.push(args);
        return {
          limit: 1,
          window: "1m",
          key: (_o, req: Request, routeCtx: any) =>
            `rl-v:${req.headers.get("x-key")}:${routeCtx?.params?.id}`,
        };
      })
      .cache((_opts, ...args) => {
        seenValidatedCacheArgs.push(args);
        return {
          ttl: 5000,
          key: (_o, req: Request, routeCtx: any) =>
            `cache-v:${req.headers.get("x-key")}:${routeCtx?.params?.id}`,
        };
      })
      .webRoute(async ({ input }) => ({ id: input.params.id }));

    const req2 = new Request("http://localhost/items/99", {
      headers: { "x-key": "tenant-b" },
    });
    const ctx2 = { params: { id: "99" } };
    const vRes = await validatedRoute(req2, ctx2);
    expect(vRes.status).toBe(200);
    expect(seenValidatedRlArgs[0]).toEqual([req2, ctx2]);
    expect(seenValidatedCacheArgs[0]).toEqual([req2, ctx2]);
  });

  it("should support cost, skip, and emit X-RateLimit-* / Retry-After headers", async () => {
    const procDef = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: { userId: "u-hdr" } }),
    });

    const weightedRoute = procDef
      .rateLimit<[bypass?: boolean]>({
        limit: 5,
        window: "1m",
        cost: ({ input }: any) => (input?.query?.bulk === "1" ? 3 : 1),
        skip: ({ input }: any) => input?.query?.admin === "1",
      })
      .webRoute(async ({ input }) => ({ ok: true, query: input.query }));

    // 1. Normal request costs 1 -> remaining 4
    const res1 = await weightedRoute(
      new Request("http://localhost/rl?bulk=0"),
      {},
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get("X-RateLimit-Limit")).toBe("5");
    expect(res1.headers.get("X-RateLimit-Remaining")).toBe("4");
    expect(Number(res1.headers.get("X-RateLimit-Reset"))).toBeGreaterThan(0);
    expect(res1.headers.get("Retry-After")).toBeNull();

    // 2. Bulk request costs 3 -> remaining 1 (1 + 3 = 4 <= 5)
    const res2 = await weightedRoute(
      new Request("http://localhost/rl?bulk=1"),
      {},
    );
    expect(res2.status).toBe(200);
    expect(res2.headers.get("X-RateLimit-Remaining")).toBe("1");

    // 3. Another bulk request costs 3 -> 4 + 3 = 7 > 5 -> blocked 429 without consuming remaining 1
    const res3 = await weightedRoute(
      new Request("http://localhost/rl?bulk=1"),
      {},
    );
    expect(res3.status).toBe(429);
    expect(res3.headers.get("X-RateLimit-Limit")).toBe("5");
    expect(res3.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(res3.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    // 4. Skipped request succeeds even while budget is low, and normal cost=1 still fits (4 + 1 = 5)
    const skipped = await weightedRoute(
      new Request("http://localhost/rl?admin=1&bulk=1"),
      {},
    );
    expect(skipped.status).toBe(200);

    const res4 = await weightedRoute(
      new Request("http://localhost/rl?bulk=0"),
      {},
    );
    expect(res4.status).toBe(200);
    expect(res4.headers.get("X-RateLimit-Remaining")).toBe("0");
  });
});
