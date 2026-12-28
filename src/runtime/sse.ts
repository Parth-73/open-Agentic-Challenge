/**
 * Dependency-free OpenAI-compatible SSE chat stream parser shared by the
 * workbench BYOK client and the standalone runtime.
 */

export interface SseChatAccumulator {
  /** Feeds decoded text; returns content deltas completed in this chunk. */
  feed(chunk: string): string[];
  /** Flushes any trailing line without a newline; returns final deltas. */
  finish(): string[];
  /** Raw accumulated assistant content. */
  content(): string;
  /** Latest raw `usage` object seen in a chunk, if any. */
  usage(): unknown;
  /** True once a `data: [DONE]` sentinel was processed. */
  isDone(): boolean;
}

export function createSseChatAccumulator(): SseChatAccumulator {
  let buffer = "";
  let content = "";
  let usage: unknown = undefined;
  let doneSeen = false;

  const handleLine = (rawLine: string, deltas: string[]) => {
    if (doneSeen) return;
    const line = rawLine.trim();
    if (!line || line.startsWith(":") || line.startsWith("event:")) return;
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === "[DONE]") {
      doneSeen = true;
      return;
    }
    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{
          delta?: { content?: string };
          message?: { content?: string };
        }>;
        usage?: unknown;
      };
      const delta =
        parsed.choices?.[0]?.delta?.content ??
        (content.length === 0 ? parsed.choices?.[0]?.message?.content : undefined);
      if (typeof delta === "string" && delta.length > 0) {
        content += delta;
        deltas.push(delta);
      }
      if (parsed.usage !== undefined && parsed.usage !== null) {
        usage = parsed.usage;
      }
    } catch {
      // Ignore malformed SSE chunks; later valid chunks may still arrive.
    }
  };

  return {
    feed(chunk: string): string[] {
      const deltas: string[] = [];
      buffer += chunk;
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        handleLine(buffer.slice(0, newlineIndex), deltas);
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf("\n");
      }
      return deltas;
    },
    finish(): string[] {
      const deltas: string[] = [];
      if (buffer.trim()) handleLine(buffer, deltas);
      buffer = "";
      return deltas;
    },
    content: () => content,
    usage: () => usage,
    isDone: () => doneSeen,
  };
}

export interface SseConsumeOptions {
  signal?: AbortSignal;
}

/**
 * Reads an SSE response body to completion, invoking `onDelta` with each
 * content delta and the raw accumulated text. Throws AbortError when the
 * optional signal fires (and cancels the reader).
 */
export async function consumeSseResponseBody(
  body: ReadableStream<Uint8Array>,
  onDelta: (delta: string, accumulated: string) => void,
  options: SseConsumeOptions = {}
): Promise<{ content: string; usage?: unknown }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const accumulator = createSseChatAccumulator();
  let aborted = false;

  const onAbort = () => {
    aborted = true;
    void reader.cancel().catch(() => {});
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const deltas = accumulator.feed(decoder.decode(value, { stream: true }));
      for (const delta of deltas) {
        onDelta(delta, accumulator.content());
      }
    }
    const finalText = decoder.decode();
    const tailDeltas = finalText ? accumulator.feed(finalText) : [];
    for (const delta of tailDeltas) {
      onDelta(delta, accumulator.content());
    }
    for (const delta of accumulator.finish()) {
      onDelta(delta, accumulator.content());
    }
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released after cancellation.
    }
  }

  if (aborted || options.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const content = accumulator.content();
  const usage = accumulator.usage();
  return usage !== undefined ? { content, usage } : { content };
}
