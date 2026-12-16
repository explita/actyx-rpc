import { RETRY } from "../../lib/constants.js";
import { calculateDelay } from "../../lib/retry-backoff.js";
import { isErrorResponse } from "../../lib/utils.js";
import type { ErrorResponse } from "../../types/misc.js";
import type { RetryBackoff, RetryOptions } from "./types.js";

function waitWithSignal(delay: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, delay);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function withRetry<TInput, TOutput>(
  handler: (
    opts: { ctx: any; input: TInput },
    ...args: unknown[]
  ) => Promise<TOutput>,
  options: RetryOptions = {},
): (opts: { ctx: any; input: TInput }, ...args: unknown[]) => Promise<TOutput> {
  const attempts = options.attempts ?? RETRY.ATTEMPTS;
  const backoff = options.backoff ?? (RETRY.BACKOFF as RetryBackoff);
  const initialDelay = options.initialDelay ?? RETRY.INITIAL_DELAY;
  const maxDelay = options.maxDelay ?? RETRY.MAX_DELAY;
  const factor = options.factor ?? RETRY.FACTOR;
  const retryIf = options.if ?? (() => true);
  const onRetry = options.onRetry;
  const onFailed = options.onFailed;

  const backoffOptions = { backoff, initialDelay, maxDelay, factor };

  return async (opts, ...args): Promise<TOutput> => {
    let lastError: ErrorResponse | unknown;
    const signal: AbortSignal | undefined = opts.ctx?.signal;

    for (let attempt = 0; attempt <= attempts; attempt++) {
      try {
        const result = await handler(opts, ...args);

        // Check if result is an error response object
        if (isErrorResponse(result)) {
          const errorResponse = result as ErrorResponse;
          lastError = errorResponse;

          const shouldRetry =
            !signal?.aborted && attempt < attempts && retryIf(errorResponse);

          if (!shouldRetry) {
            onFailed?.(errorResponse, attempt);
            throw {
              ...errorResponse,
              reason: "RETRY_EXHAUSTED",
            }; // Let resolver handle normalization
          }

          const delay = calculateDelay(attempt, backoffOptions);
          onRetry?.(errorResponse, attempt + 1, delay);
          if (!(await waitWithSignal(delay, signal))) {
            onFailed?.(errorResponse, attempt);
            throw {
              ...errorResponse,
              reason: "RETRY_EXHAUSTED",
            };
          }
          continue;
        }

        // Success - return result
        return result;
      } catch (err) {
        lastError = err;

        const shouldRetry =
          !signal?.aborted && attempt < attempts && retryIf(err as ErrorResponse);

        if (!shouldRetry) {
          onFailed?.(err as ErrorResponse, attempt);
          // Attach reason to the error object if possible, or wrap it
          if (err instanceof Error) {
            (err as any).reason = "RETRY_EXHAUSTED";
          }
          throw err;
        }

        const delay = calculateDelay(attempt, backoffOptions);
        onRetry?.(err as ErrorResponse, attempt + 1, delay);
        if (!(await waitWithSignal(delay, signal))) {
          onFailed?.(err as ErrorResponse, attempt);
          throw err;
        }
      }
    }

    throw lastError;
  };
}
