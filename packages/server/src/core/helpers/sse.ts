import type { SSEEvent } from "../../types/misc.js";
import { parseFrameworkError } from "../../lib/parse-framework-error.js";

/**
 * Formats an SSE event or raw payload into a wire-ready SSE frame.
 */
function formatSSEChunk(raw: unknown): string {
  const event =
    typeof raw === "object" && raw !== null && "data" in raw
      ? (raw as any)
      : { data: raw, type: "message" };

  let chunk = "";

  if (event.id) chunk += `id: ${event.id}\n`;
  const eventType = event.type ?? event.event;
  if (eventType) chunk += `event: ${eventType}\n`;
  if (event.retry) chunk += `retry: ${event.retry}\n`;

  // Serialize payloads as JSON so strings with newlines or JSON-like tokens round-trip losslessly
  const serialized =
    event.data === undefined
      ? ""
      : (JSON.stringify(event.data) ?? String(event.data));
  const framedData = serialized
    .split(/\r?\n/)
    .map((line) => `data: ${line}`)
    .join("\n");

  return `${chunk}${framedData}\n\n`;
}

/**
 * Transforms an AsyncIterable of SSEEvents into a web-standard ReadableStream
 * formatted for the Server-Sent Events protocol.
 */
export function createSSEResponse<TEventData = any>(
  iterator: AsyncIterable<SSEEvent<TEventData, any>> &
    Partial<AsyncIterator<SSEEvent<TEventData, any>>>,
  signal?: AbortSignal,
) {
  const encoder = new TextEncoder();
  let isClosed = false;

  const closeUpstream = async () => {
    if (isClosed) return;
    isClosed = true;
    try {
      await iterator.return?.();
    } catch {
      // Iterator already closed/terminated
    }
  };

  if (signal) {
    if (signal.aborted) {
      void closeUpstream();
    } else {
      signal.addEventListener("abort", () => void closeUpstream(), {
        once: true,
      });
    }
  }

  const stream = new ReadableStream({
    async start(controller) {
      // Flush headers & bypass proxy buffering immediately before awaiting pubsub/events
      try {
        controller.enqueue(
          encoder.encode(`: ${" ".repeat(2048)}\nretry: 3000\n\n`),
        );
      } catch {
        await closeUpstream();
        return;
      }
      try {
        for await (const raw of iterator) {
          if (isClosed || signal?.aborted) break;

          const chunk = formatSSEChunk(raw);

          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            await closeUpstream();
            break;
          }
        }
      } catch (error: any) {
        if (
          error?.name === "AbortError" ||
          error?.message?.includes("aborted") ||
          error?.message?.includes("closed")
        ) {
          return;
        }

        // Re-throw framework redirects (e.g. Next.js) so they propagate out of the catch block
        parseFrameworkError(error);

        console.error("SSE Stream Error:", error);

        if (!isClosed && !signal?.aborted) {
          const errPayload =
            typeof error === "string"
              ? { message: error, reason: "UNEXPECTED_ERROR", statusCode: 500 }
              : {
                  message: error?.message || "SSE stream error",
                  reason: error?.reason || "UNEXPECTED_ERROR",
                  statusCode: error?.statusCode || 500,
                };
          try {
            controller.enqueue(
              encoder.encode(formatSSEChunk({ type: "error", data: errPayload })),
            );
          } catch {
            // Consumer already closed the stream
          }
        }
      } finally {
        await closeUpstream();
        try {
          controller.close();
        } catch {
          // Consumer already closed the stream
        }
      }
    },
    cancel() {
      void closeUpstream();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      // Connection: "keep-alive",
    },
  });
}
