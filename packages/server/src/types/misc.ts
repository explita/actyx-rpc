import { CacheContextHelper } from "../core/cache/types";
import { PubSubAdapter } from "../lib/pubsub";

export type WindowTime =
  | `${number}${"ms" | "s" | "m" | "h" | "d" | "w" | "M"}`
  | number;

export type Prettify<T> = {
  [K in keyof T]: T[K];
} & {};

export type BaseError = {
  success: boolean;
  handlerName: string;
  statusCode: number;
  [key: string]: unknown;
};

export type MergeMeta<T, U> = Prettify<
  {
    [K in keyof T]: K extends keyof U
      ? U[K] extends never
        ? T[K]
        : U[K]
      : T[K];
  } & U
>;

export type ProcedureType = "query" | "mutation" | "sse" | "ws" | "webRoute";

export type BaseContext<TMeta = any, TName extends string = string> = {
  handlerName: TName;
  type: ProcedureType;
  meta: TMeta;
  pubsub: PubSubAdapter;
  cache: CacheContextHelper<any, any>;
  signal: AbortSignal;
};

export type ExtraCtx<TCtx = unknown, TInput = unknown> = {
  pubsub: PubSubAdapter;
  cache: CacheContextHelper<TCtx, TInput>;
};

export type ExtraInput = {
  cursor?: RegisteredCursor;
  search?: string;
};

export type PlusMeta<T> = {
  meta: Prettify<T>;
};

export type MaybePromise<T> = Promise<T> | T;

/**
 * The normalized result type returned by every resolver's parse function.
 */
export type ResolverResult<T> =
  | { success: true; data: T }
  | { success: false; errors: Record<string, string>; message?: string };

export type { StandardSchemaV1 } from "./standard-schema.js";
import type { StandardSchemaV1 } from "./standard-schema.js";

/**
 * A schema resolver wraps any validation library into a single unified
 * interface. Use `zodResolver()` or `resolver()` from `./resolvers` to
 * create one.
 */
export type SchemaResolver<T = unknown> = {
  parse: (
    data: Record<string, unknown>,
  ) => Promise<ResolverResult<T>> | ResolverResult<T>;
  toJsonSchema?: () => Record<string, unknown>;
};

/**
 * Either a modern Standard Schema V1 instance (Zod v3.24+, Valibot, ArkType)
 * or a classic Actyx RPC SchemaResolver adapter.
 */
export type SchemaOrStandard<T = any> =
  | SchemaResolver<T>
  | StandardSchemaV1<any, T>;

/**
 * Inactive/fallback type inference for schemas and resolvers.
 */
export type InferSchemaOutput<S> =
  S extends StandardSchemaV1<any, infer Output>
    ? Output
    : S extends SchemaResolver<infer Output>
      ? Output
      : S extends {
            parse: (
              ...args: any[]
            ) =>
              | ResolverResult<infer Output>
              | Promise<ResolverResult<infer Output>>;
          }
        ? Output
        : unknown;

export type InferSchemaInput<S> =
  S extends StandardSchemaV1<infer Input, any> ? Input : InferSchemaOutput<S>;

export type InputMode = "strict" | "form" | "partial" | "patch";

export type InputCtx = {
  /**
   * Controls the caller-side TypeScript shape for procedure input.
   *
   * This is currently a type-only option. It does not change runtime parsing
   * or validation behavior. Runtime validation still comes entirely from the
   * configured resolver.
   *
   * [strict] Uses the exact inferred schema shape at the call site.
   *
   * [patch] Uses a partial object shape with strict inferred types for each key.
   *
   * [form] Uses a loose object shape where every declared key is `unknown`.
   *
   * [partial] Uses a loose partial object shape for maximum surface area.
   *
   * @default "strict"
   */
  mode?: InputMode;
};

type ResolvedMode<
  GIM extends InputMode | undefined,
  ICtx extends InputCtx,
> = ICtx["mode"] extends InputMode
  ? ICtx["mode"]
  : [GIM] extends ["form"]
    ? "form"
    : [GIM] extends ["partial"]
      ? "partial"
      : [GIM] extends ["patch"]
        ? "patch"
        : "strict";

type MappedInputValue<V> =
  V extends Array<infer E>
    ? MappedInputValue<E>[]
    : V extends Date
      ? unknown
      : V extends object
        ? { [K in keyof V]: MappedInputValue<V[K]> }
        : unknown;

export type InputParams<
  I,
  ICtx extends InputCtx,
  GIM extends InputMode | undefined,
> = [I] extends [void]
  ? void
  : ResolvedMode<GIM, ICtx> extends "strict"
    ? I
    : ResolvedMode<GIM, ICtx> extends "patch"
      ? Partial<I>
      : ResolvedMode<GIM, ICtx> extends "form"
        ? { [K in keyof I]: MappedInputValue<I[K]> }
        : Partial<{ [K in keyof I]: MappedInputValue<I[K]> }>;

export type QueryResult<
  T = unknown,
  TInput = undefined,
  TArgs extends unknown[] = unknown[],
> = ([T, null] | [null, ErrorResponse]) & {
  readonly _type?: "query";
  readonly _input?: TInput;
  readonly _args?: TArgs;
};
export type MutationResult<
  T = unknown,
  TInput = undefined,
  TArgs extends unknown[] = unknown[],
> = ([T, null] | [null, ErrorResponse]) & {
  readonly _type?: "mutation";
  readonly _input?: TInput;
  readonly _args?: TArgs;
};

export type ContextResult<T> =
  | { ok: true; ctx: T }
  | { ok: false; reason: FailureReason };

export type ErrorResponse = {
  message: string;
  reason: FailureReason;
  errors?: Record<string, string>;
} & BaseError;

export type BuiltinFailureReason =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "MAINTENANCE_MODE"
  | "VALIDATION_ERROR"
  | "UNEXPECTED_ERROR"
  | "INTERNAL_ERROR"
  | "INVALID_SESSION"
  | "ABORTED"
  | "INVALID_CACHE_KEY"
  | "EMPTY_CACHE_KEY"
  | "TIMEOUT"
  | "RETRY_EXHAUSTED"
  | "CIRCUIT_OPEN"
  | "RATE_LIMITED"
  | "RATE_LIMIT_KEY_COLLISION"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "NOT_FOUND"
  | "STREAM_BATCH_UNSUPPORTED"
  | "CLIENT_ERROR"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "HTTP_ERROR"
  | "MAX_RETRIES_EXCEEDED"
  | "BATCH_RESULT_MISSING"
  | "INVALID_BATCH_RESPONSE";

declare global {
  namespace ActyxRPC {
    /**
     * Ambient namespace to register custom error reasons globally for both
     * `@explita/actyx-rpc` and `@explita/actyx-rpc-react`.
     *
     * @example
     * declare global {
     *   namespace ActyxRPC {
     *     interface RegisterCustomErrors {
     *       reasons: "KYC_REQUIRED" | "INSUFFICIENT_FUNDS";
     *     }
     *   }
     * }
     */
    interface RegisterCustomErrors {}

    /**
     * Ambient namespace to register the global cursor type for infinite and paginated queries.
     * Defaults to `unknown` if omitted.
     *
     * @example
     * declare global {
     *   namespace ActyxRPC {
     *     interface RegisterCursor {
     *       cursor: number; // or string, or { id: string; createdAt: Date }
     *     }
     *   }
     * }
     */
    interface RegisterCursor {}

    /**
     * Ambient namespace to optionally enforce a standard return shape across
     * `.query()` and `.mutation()` handlers. Defaults to `unknown` (unconstrained)
     * when omitted.
     *
     * @example
     * declare global {
     *   namespace ActyxRPC {
     *     interface RegisterResponse {
     *       response: { success: boolean; data?: unknown; message?: string };
     *     }
     *   }
     * }
     */
    interface RegisterResponse {}
  }
}

/**
 * Register global cursor type via declaration merging.
 *
 * @example
 * ```ts
 * declare module "@explita/actyx-rpc" {
 *   interface RegisterCursor {
 *     cursor: number;
 *   }
 * }
 * ```
 */
export interface RegisterCursor extends ActyxRPC.RegisterCursor {}

export type RegisteredCursor = RegisterCursor extends { cursor: infer TCursor }
  ? TCursor
  : unknown;

/**
 * Register a global return shape contract for `.query()` and `.mutation()` handlers
 * via declaration merging. Defaults to `unknown` (unconstrained) when omitted.
 *
 * Supports a shared `response` property and/or per-procedure `query` and `mutation` overrides:
 *
 * @example
 * ```ts
 * declare module "@explita/actyx-rpc" {
 *   interface RegisterResponse {
 *     response: { success: boolean; data?: unknown; message?: string };
 *   }
 * }
 * ```
 */
export interface RegisterResponse extends ActyxRPC.RegisterResponse {}

/**
 * Resolved return type constraint for `.query()` handlers from {@link RegisterResponse}.
 */
export type RegisteredQueryResponse = RegisterResponse extends {
  query: infer Q;
}
  ? Q
  : RegisterResponse extends { response: infer R }
    ? R
    : unknown;

/**
 * Resolved return type constraint for `.mutation()` handlers from {@link RegisterResponse}.
 */
export type RegisteredMutationResponse = RegisterResponse extends {
  mutation: infer M;
}
  ? M
  : RegisterResponse extends { response: infer R }
    ? R
    : unknown;

/**
 * Register custom error reasons globally via declaration merging.
 *
 * Supports both styles:
 *
 * Style 1 (Union property):
 * ```ts
 * declare module "@explita/actyx-rpc" {
 *   interface RegisterCustomErrors {
 *     reasons: "KYC_REQUIRED" | "INSUFFICIENT_FUNDS";
 *   }
 * }
 * ```
 *
 * Style 2 (Object keys):
 * ```ts
 * declare module "@explita/actyx-rpc" {
 *   interface RegisterCustomErrors {
 *     KYC_REQUIRED: true;
 *     INSUFFICIENT_FUNDS: true;
 *   }
 * }
 * ```
 */
export interface RegisterCustomErrors extends ActyxRPC.RegisterCustomErrors {}

export type CustomFailureReason =
  | (RegisterCustomErrors extends { reasons: infer R extends string }
      ? R
      : never)
  | (Exclude<keyof RegisterCustomErrors, "reasons"> extends never
      ? never
      : Extract<Exclude<keyof RegisterCustomErrors, "reasons">, string>);

export type FailureReason = BuiltinFailureReason | CustomFailureReason;

export type SSEEvent<T = any, TInput = undefined> = {
  type: string;
  data: T;
  id?: string;
  retry?: number;
};

export type WSEvent<TData = any, TType extends string = string> = {
  type: TType;
  data?: TData;
  id?: string;
  [key: string]: any;
};

export type SubscriptionEmit<T> = (data: T) => void;
export type SubscriptionCleanup = () => void | Promise<void>;
export type SubscriptionResult = MaybePromise<SubscriptionCleanup>;

export type WSServerHandler<
  Ctx = any,
  I = any,
  In = any,
  Out extends WSEvent = WSEvent,
> = (opts: {
  ctx: Ctx;
  input: I;
  send: (event: Out) => void;
  broadcast?: (event: Out) => void;
  onMessage: (cb: (data: In) => void) => void;
  onClose: (cb: () => void) => void;
  onError: (cb: (err: any) => void) => void;
}) => void | Promise<void>;

export type UnionToIntersection<U> = (
  U extends any ? (k: U) => void : never
) extends (k: infer I) => void
  ? I
  : never;

export type IsAny<T> = 0 extends 1 & T ? true : false;

export type SafeNextCtx<T> =
  IsAny<T> extends true
    ? {}
    : [T] extends [never]
      ? {}
      : [T] extends [Record<string, any>]
        ? T
        : {};

export type SafeNextInput<T> =
  IsAny<T> extends true
    ? {}
    : [T] extends [never]
      ? {}
      : [T] extends [Record<string, any>]
        ? T
        : {};

/**
 * The value returned by `next()` inside a middleware.
 *
 * Deliberately a single object type (not the wider `MiddlewareResult` union) so
 * `InferMiddlewareNextCtx` / `InferMiddlewareNextInput` can extract its generics
 * deterministically.
 */
export type NextMarker<NextCtx, NextInput = never> = {
  readonly _isNext: true;
  ctx: NextCtx;
  input?: NextInput;
};

/** Input fields contributed by a middleware or plugin, normalized to `{}` when absent. */
export type InferMiddlewareNextInput<T> = T extends (...args: any[]) => infer R
  ? R extends Promise<infer PR>
    ? PR extends { _isNext: true; input?: infer IN }
      ? SafeNextInput<IN>
      : {}
    : R extends { _isNext: true; input?: infer IN }
      ? SafeNextInput<IN>
      : {}
  : {};

export type InferPluginNextInput<T> = T extends { onBefore: infer MW }
  ? InferMiddlewareNextInput<MW>
  : {};

/**
 * Folds a middleware's input additions onto the accumulated input type.
 * Overrides win (`Omit` + intersection), so a middleware may narrow or re-type a field.
 */
export type MergeInput<TCur, TNext> = [keyof TNext] extends [never]
  ? TCur
  : Prettify<Omit<TCur, keyof TNext> & TNext>;

/**
 * The input type seen by a terminal handler or an input-aware callback:
 * schema input (`I`) + enriched fields (`TEnrich`) + middleware additions (`TInputAdd`).
 */
export type MergedInput<I, TEnrich, TInputAdd = {}> = [keyof TInputAdd] extends [
  never,
]
  ? [I] extends [void | undefined]
    ? TEnrich
    : Prettify<I & TEnrich>
  : [I] extends [void | undefined]
    ? Prettify<TEnrich & TInputAdd>
    : Prettify<I & TEnrich & TInputAdd>;

export type MergedRootInput<TMiddlewares, TPlugins> = Prettify<
  (TMiddlewares extends readonly any[]
    ? SafeNextInput<
        UnionToIntersection<InferMiddlewareNextInput<TMiddlewares[number]>>
      >
    : {}) &
    (TPlugins extends readonly any[]
      ? SafeNextInput<UnionToIntersection<InferPluginNextInput<TPlugins[number]>>>
      : {})
>;

export type InferMiddlewareNextCtx<T> = T extends (...args: any[]) => infer R
  ? R extends Promise<infer PR>
    ? PR extends { _isNext: true; ctx: infer C }
      ? SafeNextCtx<C>
      : {}
    : R extends { _isNext: true; ctx: infer C }
      ? SafeNextCtx<C>
      : {}
  : {};

export type InferPluginNextCtx<T> = T extends { onBefore: infer MW }
  ? InferMiddlewareNextCtx<MW>
  : {};

export type MergedRootCtx<TCtx, TMiddlewares, TPlugins> = Prettify<
  TCtx &
    (TMiddlewares extends readonly any[]
      ? SafeNextCtx<
          UnionToIntersection<InferMiddlewareNextCtx<TMiddlewares[number]>>
        >
      : {}) &
    (TPlugins extends readonly any[]
      ? SafeNextCtx<UnionToIntersection<InferPluginNextCtx<TPlugins[number]>>>
      : {})
>;
