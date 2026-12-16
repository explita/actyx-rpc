import { type Middleware } from "../../types/middleware.js";
import type { ErrorResponse } from "../../types/misc.js";
import { isPlainObject, mergeInputExtension } from "../../lib/utils.js";

export async function runMiddlewares(
  middlewares: Middleware<any, any, any, any, any>[],
  ctx: any,
  input: any,
  next: any,
  args: any[],
  baseError: Partial<ErrorResponse>,
): Promise<{
  ctx: any;
  input: any;
  shouldContinue: boolean;
  errorResponse?: any;
}> {
  const currentCtx = ctx;
  let currentInput = input;

  for (const mw of middlewares) {
    const mwResult = await (mw as any)(
      { ctx: currentCtx, input: currentInput, next, type: currentCtx.type },
      ...args,
    );

    if (mwResult && typeof mwResult === "object" && "_isNext" in mwResult) {
      // Continue to next middleware
      if (mwResult.input !== undefined && !isPlainObject(mwResult.input)) {
        return {
          ctx: currentCtx,
          input: currentInput,
          shouldContinue: false,
          errorResponse: {
            ...baseError,
            message: "Middleware input extensions must be plain objects",
            reason: "INVALID_MIDDLEWARE_INPUT",
            statusCode: 500,
          },
        };
      }

      if (mwResult.ctx) Object.assign(currentCtx, mwResult.ctx);
      currentInput = mergeInputExtension(currentInput, mwResult.input);
    } else if (mwResult && typeof mwResult === "object") {
      // Early return or error from middleware
      const parsed = parseMiddlewareResponse(
        mwResult as Record<string, unknown>,
      );

      return {
        ctx: currentCtx,
        input: currentInput,
        shouldContinue: false,
        errorResponse: {
          ...baseError,
          message: parsed.message || "Validation failed",
          reason: parsed.reason || "VALIDATION_ERROR",
          statusCode: Number(parsed.statusCode) || 400,
          errors: mwResult,
          ...parsed,
        },
      };
    }
  }

  return { ctx: currentCtx, input: currentInput, shouldContinue: true };
}

function parseMiddlewareResponse(data: Record<string, unknown>) {
  //all keys starting with _ should be elevated to top level
  const result: Record<string, unknown> = {};
  for (const key in data) {
    if (key.startsWith("_")) {
      result[key.slice(1)] = data[key];
    } else {
      result[key] = data[key];
    }
  }
  return result;
}
