---
sidebar_position: 3
title: Rate Limiting
---

# Rate Limiting

Protect your procedures from abuse by limiting the number of calls from a specific user, IP, or key.

The rate limiting policy uses the cache adapter configured in `createProcedure` to store and check request logs.

> [!NOTE]
> **Production Scaling**: While rate limiting works out-of-the-box using the default in-memory cache, it is highly recommended to configure a [Redis Cache Adapter](./caching#redis-cache-adapter) in multi-server or load-balanced production environments to ensure rate limit states are synchronized globally.

```ts
const sendMessage = procedure
  .input(
    zodResolver(
      z.object({ recipientId: z.string(), message: z.string() }),
    ),
  )
  .rateLimit({
    limit: 10,
    window: "1m",
    key: ({ ctx, input }) => `${ctx.userId}:${input.recipientId}`,
  })
  .mutation(async ({ input }) => {
    // ...
  });
```

## Rate Limiting Options

| Option          | Type                                                                       | Default | Description                                                    |
| :-------------- | :------------------------------------------------------------------------- | :------ | :------------------------------------------------------------- |
| `limit`         | `number`                                                                   | `100`   | Number of requests allowed per window.                         |
| `window`        | `WindowTime`                                                               | `"1m"`  | Time window (e.g. `"1m"`, `"5m"`, `"1h"`, `"1d"`).             |
| `key`           | `(opts: { ctx, input }, ...args) => MaybePromise<string>`                  | —       | Custom key generator function (receives `{ ctx, input }` and positional `...args`). Can be async. Defaults to user identity / IP. |
| `cost`          | `number \| ((opts: { ctx, input }, ...args) => MaybePromise<number>)`      | `1`     | Number of quota units this request consumes (can be dynamic per request). |
| `skip`          | `boolean \| ((opts: { ctx, input }, ...args) => MaybePromise<boolean>)`    | `false` | Bypass this rate-limit rule when `true` is returned. |
| `headers`       | `boolean`                                                                  | `true`  | Emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` (on `429`) on HTTP responses. |
| `message`       | `string`                                                                   | —       | Custom error message to return when rate-limited.              |
| `onRateLimited` | `(key, limit, windowMs, req, context) => void`                             | —       | Callback triggered when a rate limit is exceeded.              |

## Stacked Rate Limits & Cooldowns

You can chain multiple `.rateLimit()` calls on the same procedure to combine short burst/cooldown protection with longer sustained quotas. Rate limit buckets are automatically scoped by normalized window (`ratelimit:<windowMs>:<key>`). Identical static default-key rules with the same window throw `RATE_LIMIT_KEY_COLLISION` at builder time, while dynamic key collisions at runtime return `[null, error]` with `reason: "RATE_LIMIT_KEY_COLLISION"` (without throwing):

```ts
const sendOtp = procedure
  .rateLimit({ limit: 1, window: "10s", message: "Please wait 10s before retrying" })
  .rateLimit({ limit: 5, window: "1h", message: "Hourly OTP limit reached" })
  .mutation(async ({ input }) => {
    // ...
  });
```

## Dynamic Rate Limit Options (Factory Function)

`.rateLimit()` also accepts a factory function `(opts, ...args) => rateLimitOptions | null | undefined` (with an optional `.rateLimit<[...]>()` tuple generic) to dynamically vary limits/keys per user tier or return `null`/`undefined` to bypass rate limiting:

```ts
const exportReport = procedure
  .rateLimit<[format: string, skip?: boolean]>(({ ctx }, format, skip) => {
    if (skip || ctx.user?.isAdmin) return null; // Bypass rate limiting
    return {
      limit: ctx.user?.isPro ? 20 : 3,
      window: "1h",
      key: (_o, fmt) => `export:${ctx.userId}:${fmt}`,
    };
  })
  .query(async (_opts, format: string, _skip?: boolean) => {
    // ...
  });
```

## Default Key Strategy

If no custom `key` generator function is defined, Actyx RPC automatically resolves the rate limit identity using the first available property in this order:

1. `ctx.id`
2. `ctx.userId`
3. `ctx.ip`
4. `"anonymous"` (failsafe)
