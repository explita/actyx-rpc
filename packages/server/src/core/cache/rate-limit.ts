import { ActyxError } from "../../lib/error.js";
import { parseWindow } from "../../lib/utils.js";
import type {
  CacheAdapter,
  RateLimitOptions,
  RateLimitOptionsInput,
} from "./types.js";

const defaultGetKey = ({ ctx }: { ctx: any }) =>
  ctx.id || ctx.userId || ctx.ip || ctx?.params?.ip || "anonymous";

export type RateLimitCheckResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetTime: number;
  retryAfterSeconds?: number;
  headersEnabled: boolean;
  error?: {
    success: false;
    message: string;
    reason: "RATE_LIMITED";
    statusCode: 429;
    retryAfter: string;
  };
};

export function buildRateLimitHeaders(
  result: Pick<
    RateLimitCheckResult,
    | "allowed"
    | "limit"
    | "remaining"
    | "resetTime"
    | "retryAfterSeconds"
    | "headersEnabled"
  >,
): Record<string, string> | undefined {
  if (
    !result.headersEnabled ||
    !Number.isFinite(result.limit) ||
    !Number.isFinite(result.resetTime)
  ) {
    return undefined;
  }

  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(Math.max(0, result.remaining)),
    "X-RateLimit-Reset": String(Math.ceil(result.resetTime / 1000)),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(
      result.retryAfterSeconds ??
        Math.max(1, Math.ceil((result.resetTime - Date.now()) / 1000)),
    );
  }

  return headers;
}

export async function checkRateLimit(
  cache: CacheAdapter,
  optionsOrList: RateLimitOptionsInput | RateLimitOptionsInput[],
  input: unknown,
  ctx: any,
  req: Request,
  context: any,
  extraArgs: any[] = [],
): Promise<RateLimitCheckResult> {
  const ruleInputs = Array.isArray(optionsOrList)
    ? optionsOrList
    : [optionsOrList];

  const resolvedRules: {
    options: RateLimitOptions;
    limit: number;
    cost: number;
    windowStr: string | number;
    windowMs: number;
    key: string;
    cacheKey: string;
    cachedEntry?: { count: number; resetTime: number };
  }[] = [];

  const seenCacheKeys = new Set<string>();
  const now = Date.now();

  // 1. Resolve all dynamic rules & keys, and detect any key collisions up front
  for (const ruleInput of ruleInputs) {
    const options =
      typeof ruleInput === "function"
        ? await ruleInput({ ctx, input }, ...extraArgs)
        : ruleInput;

    // Allow dynamic rate limit factories to skip/bypass a rule by returning null/undefined
    if (!options) continue;

    const shouldSkip =
      typeof options.skip === "function"
        ? await options.skip({ ctx, input }, ...extraArgs)
        : Boolean(options.skip);
    if (shouldSkip) continue;

    const limit = options.limit ?? 100;
    const rawCost =
      typeof options.cost === "function"
        ? await options.cost({ ctx, input }, ...extraArgs)
        : (options.cost ?? 1);
    const cost =
      typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0
        ? rawCost
        : 1;
    const windowStr = options.window ?? "1m";
    const windowMs = parseWindow(windowStr);
    const getKey = options.key ?? defaultGetKey;
    const key = String(await getKey({ ctx, input }, ...extraArgs));
    const cacheKey = `ratelimit:${windowMs}:${key}`;

    if (seenCacheKeys.has(cacheKey)) {
      throw new ActyxError(
        `Rate limit key collision detected for key "${key}" and window "${windowStr}" (${cacheKey}). Stacked .rateLimit() rules must use distinct windows or custom keys.`,
        { reason: "RATE_LIMIT_KEY_COLLISION", statusCode: 500 },
      );
    }
    seenCacheKeys.add(cacheKey);

    const cached = await cache.get<{ count: number; resetTime: number }>(
      cacheKey,
    );
    resolvedRules.push({
      options,
      limit,
      cost,
      windowStr,
      windowMs,
      key,
      cacheKey,
      cachedEntry: cached?.data,
    });
  }

  if (resolvedRules.length === 0) {
    return {
      allowed: true,
      limit: Infinity,
      remaining: Infinity,
      resetTime: now,
      headersEnabled: false,
    };
  }

  const headersEnabled = resolvedRules.some((r) => r.options.headers !== false);

  // 2. Check all rules before committing any counter increments
  for (const rule of resolvedRules) {
    const entry = rule.cachedEntry;
    const isActiveWindow = Boolean(entry && now <= entry.resetTime);
    const currentCount = isActiveWindow ? entry!.count : 0;
    const exceedsLimit =
      (isActiveWindow && currentCount >= rule.limit) ||
      currentCount + rule.cost > rule.limit;

    if (exceedsLimit) {
      const resetTime = isActiveWindow
        ? entry!.resetTime
        : now + rule.windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetTime - now) / 1000),
      );
      rule.options.onRateLimited?.(
        rule.key,
        rule.limit,
        rule.windowMs,
        req,
        context,
      );
      return {
        allowed: false,
        limit: rule.limit,
        remaining: 0,
        resetTime,
        retryAfterSeconds,
        headersEnabled: rule.options.headers !== false,
        error: {
          success: false,
          message:
            rule.options.message ??
            `Too many requests. Limit: ${rule.limit} per ${rule.windowStr}`,
          reason: "RATE_LIMITED",
          statusCode: 429,
          retryAfter: new Date(resetTime).toISOString(),
        },
      };
    }
  }

  // 3. All rules passed — commit increments
  let minRemaining = Infinity;
  let tightestLimit = Infinity;
  let tightestReset = Infinity;

  for (const rule of resolvedRules) {
    const entry = rule.cachedEntry;
    const isFresh = !entry || now > entry.resetTime;
    const resetTime = isFresh ? now + rule.windowMs : entry!.resetTime;
    const newCount = isFresh ? rule.cost : entry!.count + rule.cost;
    const ttl = isFresh ? rule.windowMs : Math.max(0, entry!.resetTime - now);

    await cache.set(rule.cacheKey, { count: newCount, resetTime }, { ttl });

    const remaining = Math.max(0, rule.limit - newCount);
    if (remaining < minRemaining) {
      minRemaining = remaining;
      tightestLimit = rule.limit;
      tightestReset = resetTime;
    } else if (remaining === minRemaining && resetTime < tightestReset) {
      tightestLimit = rule.limit;
      tightestReset = resetTime;
    }
  }

  return {
    allowed: true,
    limit: tightestLimit,
    remaining: minRemaining,
    resetTime: tightestReset,
    headersEnabled,
  };
}
