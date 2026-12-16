import { rpcStorage, httpStorage } from "./rpc-storage.js";
import {
  getFinalStatusCode,
  isErrorResponse,
  isOnlyExtraInputs,
  isValidObj,
  linkAbortSignal,
  normalizeInput,
  parseInput,
  splitNextExtensions,
} from "../../lib/utils.js";
import { type Middleware } from "../../types/middleware.js";
import type { ProcedureConfig, ProcedureProps } from "../../types/procedure.js";
import {
  buildRateLimitHeaders,
  checkRateLimit,
} from "../cache/rate-limit.js";
import type { CacheAdapter, RateLimitOptionsInput } from "../cache/types.js";
import { invalidateCache } from "../cache/invalidate.js";
import { startSpan, recordError } from "../telemetry/tracer.js";
import { runMiddlewares } from "./run-middlewares.js";
import { PubSubAdapter } from "../../lib/pubsub.js";

/**
 * Resolves `input` and positional `args` consistently for schema-less calls
 * (both during pre-validation rate limiting and in the no-resolver execution path).
 */
function resolveSchemalessInvocation<P>(
  type: ProcedureConfig<any, any>["type"],
  payload: unknown,
  args: P[],
): { input: unknown; args: P[] } {
  if (type === "webRoute") {
    return { input: payload ?? {}, args };
  }
  if (type === "query" && isOnlyExtraInputs(payload) && args.length > 0) {
    return { input: payload, args };
  }
  const nextArgs =
    payload !== undefined && payload !== null
      ? ([payload, ...args] as P[])
      : args;
  if (type === "query" && (payload === undefined || isValidObj(payload))) {
    return { input: payload ?? {}, args: nextArgs };
  }
  return { input: payload, args: nextArgs };
}

export function handlerResolver<O, P = any>(
  handler: (opts: { ctx: any; input: any }, ...args: P[]) => Promise<O>,
  /**
   * Base procedure options
   */
  opts: ProcedureProps<any, any, any>,
  config: ProcedureConfig<any, any>,
  cache: CacheAdapter,
  pubsub: PubSubAdapter,
) {
  const procedureOpts: ProcedureProps<any, any, any> = opts ?? {};

  return async function (
    this: any,
    payload?: Record<string, unknown> | FormData,
    ...args: P[]
  ) {
    const originalArgs = args;

    const caller = (config as any).caller || this?._def?.caller;
    if (caller) {
      return caller(payload, ...args);
    }

    const start = performance.now();
    let input: unknown = payload;
    let rootCtx: any;

    let span: any = null;
    if (config.telemetry) {
      span = startSpan(`RPC ${config.name}`, {
        "rpc.method": config.name,
      });
    }

    const baseError = {
      success: false,
      handlerName: config.name,
    };

    // Ambient HTTP context resolution (from httpStorage or caller binding)
    const httpScope = httpStorage.getStore();
    const isFirstArgRequest =
      typeof Request !== "undefined" && originalArgs[0] instanceof Request;
    const req: Request | undefined =
      httpScope?.req ??
      (this as any)?.req ??
      (isFirstArgRequest ? (originalArgs[0] as Request) : undefined);

    const context: any =
      httpScope?.context ??
      (this as any)?.context ??
      (this as any)?.options ??
      (isFirstArgRequest ? originalArgs[1] : undefined);

    const invocationController = new AbortController();
    const unlinkReqSignal = linkAbortSignal(req?.signal, invocationController);

    const baseCtx: Record<string, any> = {
      handlerName: config.name,
      type: config.type,
      meta: { ...(procedureOpts.meta ?? {}), ...(config.meta ?? {}) },
      pubsub,
      signal: invocationController.signal,
      ...(req ? { req } : {}),
      ...(context !== undefined ? { context } : {}),
    };

    let currentCtx: any = baseCtx;

    try {
      // Attach cache helper to ctx for full manual cache access & invalidation
      currentCtx.cache = {
        get: <T>(key: string) => cache.get<T>(key),
        set: <T>(key: string, data: T, opts?: any) =>
          cache.set(key, data, opts),
        has: (key: string) => cache.has(key),
        delete: (key: string) => cache.delete(key),
        clear: () => cache.clear(),
        remember: <T>(key: string, fn: () => Promise<T>, opts?: any) =>
          cache.remember(key, fn, opts),

        clearByPattern: cache.clearByPattern
          ? (pattern: string) => cache.clearByPattern!(pattern)
          : undefined,
        invalidateByTag: cache.invalidateByTag
          ? (tag: string) => cache.invalidateByTag!(tag)
          : undefined,
        invalidate: (options: any) =>
          invalidateCache(cache, options, {
            ctx: currentCtx,
            input: enrichedData ?? payload ?? {},
          }),
      };

      // 1. Context Creation Bypass
      // We reuse existing context from AsyncLocalStorage if available
      const existingCtx = (this as any)?.ctx || rpcStorage.getStore();

      if (existingCtx) {
        rootCtx = { ok: true, ctx: existingCtx };
      } else {
        rootCtx =
          typeof opts.createContext === "function"
            ? req !== undefined || context !== undefined
              ? await (opts.createContext as any)(baseCtx, req, context)
              : await (opts.createContext as any)(baseCtx, ...originalArgs)
            : { ok: true, ctx: {} };
      }

      if (!rootCtx.ok) {
        const customError = await (opts.onContextError as any)?.(
          {
            reason: rootCtx.reason,
            ctx: { ...baseCtx, ...rootCtx },
          },
          req ?? originalArgs[0],
          context ?? originalArgs[1],
        );

        if (customError) {
          return [null, { statusCode: 401, ...customError }];
        }

        return [
          null,
          {
            ...baseError,
            message: "Unauthorized",
            reason: rootCtx.reason,
            statusCode: 401,
          },
        ];
      }

      currentCtx = {
        ...baseCtx,
        ...rootCtx.ctx,
      };

      currentCtx.pubsub = pubsub;

      // 2. Authorize (Runs even on bypass to ensure permission integrity)
      if (config.authorize) {
        const authResult = await (config.authorize as any)(
          currentCtx,
          req ?? originalArgs[0],
          context ?? originalArgs[1],
        );
        if (
          authResult === false ||
          (typeof authResult === "object" && authResult.success === false)
        ) {
          return [
            null,
            {
              ...baseError,
              message: "Forbidden",
              reason: "FORBIDDEN",
              statusCode: 403,
              ...(typeof authResult === "object" ? authResult : {}),
            },
          ];
        }
      }

      // 3. Rate Limit (Runs even on bypass)
      if (config.rateLimit?.enabled) {
        const schemaless = !config.resolver
          ? resolveSchemalessInvocation(config.type, payload, args)
          : undefined;
        const rateLimitInput = schemaless
          ? payload === undefined
            ? {}
            : schemaless.input
          : input;
        const rateLimitArgs = schemaless ? schemaless.args : args;
        const result = await checkRateLimit(
          cache,
          config.rateLimit.options!,
          rateLimitInput,
          currentCtx,
          (req ?? originalArgs[0]) as any,
          context ?? originalArgs[1],
          rateLimitArgs,
        );

        const rlHeaders = buildRateLimitHeaders(result);
        if (rlHeaders) {
          if (this && typeof this === "object") {
            (this as any).rateLimitHeaders = rlHeaders;
          }
          if (httpScope && (this === httpScope || !httpScope.rateLimitHeaders)) {
            httpScope.rateLimitHeaders = rlHeaders;
          }
        }

        if (!result?.allowed) return [null, { ...baseError, ...result?.error }];
      }

      const isMock = config.mock && process.env.ACTYX_MOCK === "true";

      // 4. Validation
      if (config.resolver && !isMock) {
        const rawData = normalizeInput(payload);
        const result = await config.resolver.parse(rawData);
        if (!result.success) {
          const error = {
            ...baseError,
            message: config.validationHint,
            reason: "VALIDATION_ERROR",
            statusCode: 400,
            ...result,
          };

          if (opts.onError) {
            const onErrorRes = await (opts.onError as any)(
              {
                error,
                ctx: currentCtx,
                input: rawData,
                args: originalArgs,
              },
              ...originalArgs,
            );
            if (onErrorRes && typeof onErrorRes === "object") {
              return [
                null,
                {
                  ...error,
                  ...onErrorRes,
                },
              ];
            }
          }

          return [null, error];
        }

        input =
          config.type === "query" && isValidObj(result.data)
            ? parseInput(result.data, rawData)
            : result.data;
      } else {
        const schemaless = resolveSchemalessInvocation(
          config.type,
          payload,
          args,
        );
        input = schemaless.input;
        args = schemaless.args;
      }

      const enrichment =
        (await (opts.enrichInput as any)?.(
          {
            ...rootCtx.ctx,
            meta: baseCtx.meta,
            type: config.type,
          },
          req ?? originalArgs[0],
          context ?? originalArgs[1],
        )) ?? {};

      let enrichedData = isValidObj(input)
        ? {
            ...enrichment,
            ...(input as any),
          }
        : input !== undefined
          ? input
          : enrichment;

      // Run plugin.validate() hooks
      for (const plugin of config.plugins ?? []) {
        if (plugin.validate) {
          const vResult = await plugin.validate(enrichedData);
          if (!vResult.success) {
            return [
              null,
              {
                ...baseError,
                //@ts-ignore
                message: vResult._message ?? opts.validationHint,
                ...vResult,
                reason: "VALIDATION_ERROR",
                statusCode: 400,
              },
            ];
          } else if (
            vResult.data &&
            typeof vResult.data === "object" &&
            !Array.isArray(vResult.data)
          ) {
            enrichedData = {
              ...enrichedData,
              ...vResult.data,
            };
          }
        }
      }

      const next = (payload?: any) => {
        const ext = splitNextExtensions(payload);
        return {
          _isNext: true,
          ctx: ext.ctx ?? currentCtx,
          input: ext.input,
        };
      };

      // Run combined middlewares
      const allMiddlewares = [
        ...(config.middlewares ?? []),
        ...(config.plugins ?? []).map((p) => p.onBefore).filter(Boolean),
      ] as Middleware<any, any, any, any, any>[];

      const mwResult = await runMiddlewares(
        allMiddlewares,
        currentCtx,
        enrichedData,
        next,
        originalArgs,
        baseError,
      );

      if (!mwResult.shouldContinue) {
        return [null, mwResult.errorResponse];
      } else {
        currentCtx = mwResult.ctx;
        enrichedData = mwResult.input;
      }

      // Execute handler within the AsyncLocalStorage context
      const result = await rpcStorage.run(currentCtx, async () => {
        return config.mock && process.env.ACTYX_MOCK === "true"
          ? await (config.mock as any)(
              { ctx: currentCtx, input: enrichedData },
              ...originalArgs,
            )
          : await handler({ ctx: currentCtx, input: enrichedData }, ...args);
      });

      // Run plugin.onAfter() hooks
      for (const plugin of config.plugins ?? []) {
        Promise.resolve(plugin.onAfter?.(currentCtx, result)).catch((err) =>
          console.error(err),
        );
      }

      const isError = isErrorResponse(result);

      if (isError) {
        // Run plugin.onError() hooks — may return an error response override
        for (const plugin of config.plugins ?? []) {
          const pluginErrorRes = await Promise.resolve(
            plugin.onError?.({
              error: result,
              ctx: currentCtx,
              input: enrichedData,
              args,
            }),
          ).catch(() => undefined);
          if (pluginErrorRes && typeof pluginErrorRes === "object") {
            return [
              null,
              {
                ...baseError,
                ...pluginErrorRes,
              },
            ];
          }
        }
        if (opts.onError) {
          const onErrorRes = await (opts.onError as any)(
            {
              error: result,
              ctx: { ...currentCtx },
              input: enrichedData,
              args,
            },
            ...originalArgs,
          );
          if (onErrorRes && typeof onErrorRes === "object") {
            return [
              null,
              {
                reason: "UNEXPECTED_ERROR",
                statusCode: 500,
                ...baseError,
                ...onErrorRes,
              },
            ];
          }
        }
        return [null, result];
      }

      if (span) {
        span.setAttribute("rpc.success", true);
        span.end();
      }

      const end = performance.now();

      Promise.resolve(
        (opts.onSuccess as any)?.(
          {
            ctx: { ...baseCtx, ...currentCtx },
            input: enrichedData,
            output: result,
            duration: end - start,
            args,
          },
          ...originalArgs,
        ),
      ).catch((err) => console.error(err));

      // 10. Validate Output
      if (config.outputResolver && !isMock) {
        const outputResult = await config.outputResolver.parse(
          result as Record<string, unknown>,
        );

        if (!outputResult.success) {
          return [
            null,
            {
              ...baseError,
              message: "Output validation failed",
              reason: "UNEXPECTED_ERROR",
              statusCode: 500,
              errors: outputResult.errors,
            },
          ];
        }
        return [outputResult.data as any, null];
      }

      return [result as any, null];
    } catch (error: any) {
      // Run plugin.onError() hooks — may return an error response override
      for (const plugin of config.plugins ?? []) {
        const pluginErrorRes = await Promise.resolve(
          plugin.onError?.({
            error,
            ctx: currentCtx,
            input,
            args,
          }),
        ).catch(() => undefined);
        if (pluginErrorRes && typeof pluginErrorRes === "object") {
          return [
            null,
            {
              ...baseError,
              ...pluginErrorRes,
            },
          ];
        }
      }

      if (span) {
        recordError(span, error);
        span.end();
      }

      if (opts.onError) {
        const onErrorRes = await (opts.onError as any)(
          {
            error: typeof error === "string" ? { message: error } : error,
            //@ts-ignore
            ctx: { ...baseCtx, ...rootCtx?.ctx },
            input,
            args,
          },
          ...originalArgs,
        );
        if (onErrorRes && typeof onErrorRes === "object") {
          return [
            null,
            {
              statusCode: getFinalStatusCode(error),
              ...baseError,
              ...onErrorRes,
            },
          ];
        }
      } else {
        if (process.env.NODE_ENV === "development") {
          console.error(`[Procedure Error (${baseError.handlerName})]:`, error);
        }
      }
      return [
        null,
        {
          ...baseError,
          message:
            error?.message ??
            (typeof error === "string"
              ? error
              : "An unexpected error occurred"),
          reason: error?.reason ?? "UNEXPECTED_ERROR",
          statusCode: getFinalStatusCode(error),
          ...(typeof error === "object" && error !== null ? error : {}),
        },
      ];
    } finally {
      if (config.type !== "sse") {
        unlinkReqSignal();
      }
    }
  };
}
