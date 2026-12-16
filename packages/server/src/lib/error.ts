import type { BuiltinFailureReason, FailureReason } from "../types/misc.js";

type ActyxErrorBaseOptions = {
  /** Human-readable error message exposed in the RPC error response. */
  message?: string;
  /** Failure reason code (built-in or registered via `RegisterCustomErrors`). Defaults to `"BAD_REQUEST"`. */
  reason?: FailureReason;
  /** HTTP status code. Auto-derived from `reason` when omitted (defaults to `400`). */
  statusCode?: number;
  /** Optional field-level validation errors (`Record<string, string>`). */
  errors?: Record<string, string>;
  /** Optional underlying cause (stored non-enumerably so it is not serialized to clients). */
  cause?: unknown;
};

/**
 * Configuration options accepted by {@link ActyxError}.
 */
export type ActyxErrorOptions = ActyxErrorBaseOptions & {
  /** Additional enumerable metadata properties attached to the error response. */
  [key: string]: unknown;
};

type ActyxErrorMessageOptions = Omit<ActyxErrorBaseOptions, "message"> & {
  [key: string]: unknown;
};

type ActyxErrorHelperInput =
  | string
  | (Omit<ActyxErrorBaseOptions, "reason"> & {
      [key: string]: unknown;
    });

type ActyxErrorOptionsWithoutMessageAndReason = Omit<
  ActyxErrorBaseOptions,
  "message" | "reason"
> & {
  [key: string]: unknown;
};

const DEFAULT_STATUS_BY_REASON: Partial<Record<BuiltinFailureReason, number>> =
  {
    BAD_REQUEST: 400,
    VALIDATION_ERROR: 400,
    INVALID_CACHE_KEY: 400,
    EMPTY_CACHE_KEY: 400,
    STREAM_BATCH_UNSUPPORTED: 400,
    UNAUTHORIZED: 401,
    INVALID_SESSION: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    RATE_LIMITED: 429,
    INTERNAL_ERROR: 500,
    UNEXPECTED_ERROR: 500,
    MAINTENANCE_MODE: 503,
    CIRCUIT_OPEN: 503,
    RETRY_EXHAUSTED: 503,
    TIMEOUT: 504,
  };

const RESERVED_KEYS = new Set([
  "message",
  "reason",
  "statusCode",
  "errors",
  "cause",
  "name",
  "stack",
  "code",
  "__proto__",
  "constructor",
  "prototype",
]);

function buildErrorWithReason(
  defaultReason: FailureReason,
  defaultMessage: string,
  messageOrOpts: ActyxErrorHelperInput = defaultMessage,
  opts?: ActyxErrorOptionsWithoutMessageAndReason,
): ActyxError {
  if (typeof messageOrOpts === "string") {
    return new ActyxError(messageOrOpts, { ...opts, reason: defaultReason });
  }
  return new ActyxError({
    message: defaultMessage,
    ...messageOrOpts,
    reason: defaultReason,
  });
}

/**
 * Standard RPC error class that handlers and middlewares can throw to produce a typed
 * `ErrorResponse` tuple `[null, error]` with automatic HTTP status mapping.
 *
 * @example
 * ```ts
 * throw new ActyxError("Email is already taken"); // 400 BAD_REQUEST
 * throw new ActyxError("User not found", { reason: "NOT_FOUND" }); // 404
 * throw ActyxError.forbidden("Admin access required"); // 403
 * ```
 */
export class ActyxError extends Error {
  public readonly statusCode: number;
  public readonly reason: FailureReason;
  public readonly code: string;
  public readonly errors?: Record<string, string>;

  constructor(message: string, options?: ActyxErrorMessageOptions);
  constructor(options: ActyxErrorOptions);
  constructor(
    messageOrOpts: string | ActyxErrorOptions,
    options?: ActyxErrorMessageOptions,
  ) {
    const resolvedOpts: ActyxErrorOptions =
      typeof messageOrOpts === "string"
        ? { ...options, message: messageOrOpts }
        : messageOrOpts;

    const reason: FailureReason = resolvedOpts.reason ?? "BAD_REQUEST";
    const statusCode =
      resolvedOpts.statusCode ??
      DEFAULT_STATUS_BY_REASON[reason as BuiltinFailureReason] ??
      400;
    const message =
      resolvedOpts.message ??
      (statusCode >= 500 ? "Internal server error" : "Bad request");

    super(message);
    Object.setPrototypeOf(this, new.target.prototype);

    this.name = "ActyxError";
    this.reason = reason;
    this.statusCode = statusCode;
    this.code = reason;

    if (resolvedOpts.errors !== undefined) {
      this.errors = resolvedOpts.errors;
    }

    if (resolvedOpts.cause !== undefined) {
      Object.defineProperty(this, "cause", {
        value: resolvedOpts.cause,
        enumerable: false,
        configurable: true,
        writable: true,
      });
    }

    for (const [key, value] of Object.entries(resolvedOpts)) {
      if (!RESERVED_KEYS.has(key) && value !== undefined) {
        (this as Record<string, unknown>)[key] = value;
      }
    }
  }

  /** Creates a `400 BAD_REQUEST` {@link ActyxError}. */
  static badRequest(
    messageOrOpts: ActyxErrorHelperInput = "Bad request",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason(
      "BAD_REQUEST",
      "Bad request",
      messageOrOpts,
      opts,
    );
  }

  /** Creates a `400 VALIDATION_ERROR` {@link ActyxError}. */
  static validation(
    messageOrOpts: ActyxErrorHelperInput = "Validation failed",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason(
      "VALIDATION_ERROR",
      "Validation failed",
      messageOrOpts,
      opts,
    );
  }

  /** Creates a `401 UNAUTHORIZED` {@link ActyxError}. */
  static unauthorized(
    messageOrOpts: ActyxErrorHelperInput = "Unauthorized",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason(
      "UNAUTHORIZED",
      "Unauthorized",
      messageOrOpts,
      opts,
    );
  }

  /** Creates a `403 FORBIDDEN` {@link ActyxError}. */
  static forbidden(
    messageOrOpts: ActyxErrorHelperInput = "Forbidden",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason("FORBIDDEN", "Forbidden", messageOrOpts, opts);
  }

  /** Creates a `404 NOT_FOUND` {@link ActyxError}. */
  static notFound(
    messageOrOpts: ActyxErrorHelperInput = "Not found",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason("NOT_FOUND", "Not found", messageOrOpts, opts);
  }

  /** Creates a `409 CONFLICT` {@link ActyxError}. */
  static conflict(
    messageOrOpts: ActyxErrorHelperInput = "Conflict",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason("CONFLICT", "Conflict", messageOrOpts, opts);
  }

  /** Creates a `429 RATE_LIMITED` {@link ActyxError}. */
  static rateLimited(
    messageOrOpts: ActyxErrorHelperInput = "Too many requests",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason(
      "RATE_LIMITED",
      "Too many requests",
      messageOrOpts,
      opts,
    );
  }

  /** Creates a `500 INTERNAL_ERROR` {@link ActyxError}. */
  static internal(
    messageOrOpts: ActyxErrorHelperInput = "Internal server error",
    opts?: ActyxErrorOptionsWithoutMessageAndReason,
  ): ActyxError {
    return buildErrorWithReason(
      "INTERNAL_ERROR",
      "Internal server error",
      messageOrOpts,
      opts,
    );
  }
}
