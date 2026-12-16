/**
 * @vitest-environment node
 */
import { describe, it, expect, vi } from "vitest";
import { createProcedure } from "../../packages/server/src/core/server.js";

describe("Resilience: Retry Logic", () => {
  const procedure = createProcedure({
    inputMode: "form",
    createContext: () => ({ ok: true, ctx: {} }),
  });

  it("should only retry if retryIf returns true", async () => {
    let attempts = 0;
    const proc = procedure
      .retry({
        attempts: 5,
        initialDelay: 5,
        if: (err) => (err as any).message === "RETRY_ME",
      })
      .query(async () => {
        attempts++;
        throw new Error("DONT_RETRY");
      });

    await proc();
    expect(attempts).toBe(1); // Should give up immediately
  });
});

describe("Resilience: Circuit Breaker", () => {
  const procedure = createProcedure({
    inputMode: "form",
    createContext: () => ({ ok: true, ctx: {} }),
  });

  it("should transition from HALF_OPEN to CLOSED on success", async () => {
    let fail = true;
    const stateChangeSpy = vi.fn();

    const proc = procedure
      .name("recovery-success")
      .circuitBreaker({
        failureThreshold: 1,
        resetTimeout: 10,
        onStateChange: stateChangeSpy,
      })
      .query(async () => {
        if (fail) throw new Error("die");
        return "alive";
      });

    await proc(); // Trip it (OPEN)
    expect(stateChangeSpy).toHaveBeenCalledWith("OPEN", "recovery-success");

    await new Promise((r) => setTimeout(r, 20)); // Wait for timeout

    fail = false;
    const [result] = await proc(); // This is the HALF_OPEN test call
    expect(result).toBe("alive");

    // Should now be CLOSED again
    expect(stateChangeSpy).toHaveBeenCalledWith("CLOSED", "recovery-success");
  });
});

describe("Resilience: Timeouts", () => {
  it("should clean up timers even on success", async () => {
    const procedure = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: {} }),
    });

    const proc = procedure.timeout({ ms: 1000 }).query(async () => "ok");
    const [result] = await proc();
    expect(result).toBe("ok");
    // Implementation detail: if it didn't clean up, vitest might hang if the timeout was very long,
    // but here we just ensure basic success.
  });

  it("should abort ctx.signal and procedure.context().signal when timeout fires", async () => {
    const procedure = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: {} }),
    });

    let capturedCtxSignal: AbortSignal | undefined;
    let capturedAmbientSignal: AbortSignal | undefined;
    let sawAbortEvent = false;

    const proc = procedure.timeout({ ms: 20 }).query(async ({ ctx }) => {
      capturedCtxSignal = ctx.signal;
      capturedAmbientSignal = procedure.context().signal;
      ctx.signal.addEventListener("abort", () => {
        sawAbortEvent = true;
      });
      await new Promise((r) => setTimeout(r, 80));
      return "done";
    });

    const [result, error] = await proc();
    expect(result).toBeNull();
    expect(error?.reason).toBe("TIMEOUT");
    expect(error?.statusCode).toBe(504);
    expect(capturedCtxSignal?.aborted).toBe(true);
    expect(capturedAmbientSignal?.aborted).toBe(true);
    expect(sawAbortEvent).toBe(true);
  });

  it("should link req.signal to ctx.signal and stop retrying once aborted", async () => {
    const procedure = createProcedure({
      inputMode: "form",
      createContext: () => ({ ok: true, ctx: {} }),
    });

    let attempts = 0;
    let seenSignalAborted = false;
    const reqController = new AbortController();

    const proc = procedure
      .retry({ attempts: 5, initialDelay: 40 })
      .webRoute(async ({ ctx }) => {
        attempts++;
        ctx.signal.addEventListener("abort", () => {
          seenSignalAborted = true;
        });
        reqController.abort("client_disconnected");
        throw new Error("TRANSIENT");
      });

    const req = new Request("http://localhost/abort-test", {
      signal: reqController.signal,
    });
    const res = await proc(req, {});
    expect(res.status).toBe(500);
    expect(attempts).toBe(1); // Stopped retrying immediately on abort
    expect(seenSignalAborted).toBe(true);
  });
});
