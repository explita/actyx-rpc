import { DEFAULT_TIMEOUT } from "../../lib/constants.js";
import { linkAbortSignal } from "../../lib/utils.js";
import { rpcStorage } from "../helpers/rpc-storage.js";
import type { ErrorResponse } from "../../types/misc.js";
import type { TimeoutOptions } from "./types.js";

export function withTimeout<TInput, TOutput>(
  handler: (
    opts: { ctx: any; input: TInput },
    ...args: unknown[]
  ) => Promise<TOutput>,
  options: TimeoutOptions = {},
): (opts: { ctx: any; input: TInput }, ...args: unknown[]) => Promise<TOutput> {
  const timeoutMs = options.ms ?? DEFAULT_TIMEOUT;
  const message = options.message ?? `Request timeout after ${timeoutMs}ms`;
  const reason = options.reason ?? "TIMEOUT";
  const onTimeout = options.onTimeout;

  return async (opts, ...args): Promise<TOutput> => {
    let timeoutId: NodeJS.Timeout;
    const attemptController = new AbortController();
    const unlinkParent = linkAbortSignal(opts.ctx?.signal, attemptController);
    const attemptOpts = opts.ctx
      ? { ...opts, ctx: { ...opts.ctx, signal: attemptController.signal } }
      : opts;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        const error: ErrorResponse = {
          success: false,
          message,
          reason,
          statusCode: 504,
          handlerName: opts.ctx?.handlerName ?? "timeout",
        };

        if (!attemptController.signal.aborted) {
          attemptController.abort(error);
        }
        onTimeout?.(timeoutMs);
        reject(error);
      }, timeoutMs);
    });

    try {
      const execPromise = attemptOpts.ctx
        ? rpcStorage.run(attemptOpts.ctx, () => handler(attemptOpts, ...args))
        : handler(attemptOpts, ...args);

      const result = await Promise.race([execPromise, timeoutPromise]);

      //@ts-ignore
      clearTimeout(timeoutId);

      return result;
    } catch (error) {
      //@ts-ignore
      clearTimeout(timeoutId);
      throw error;
    } finally {
      unlinkParent();
    }
  };
}
