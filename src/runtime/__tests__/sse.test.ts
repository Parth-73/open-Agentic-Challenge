import { describe, expect, it } from "vitest";
import { consumeSseResponseBody, createSseChatAccumulator } from "../sse";

describe("SSE chat accumulator", () => {
  it("buffers split lines, ignores comments/events/bad JSON, and captures usage", () => {
    const acc = createSseChatAccumulator();
    expect(acc.feed(": comment\n\nevent: ping\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Hel")).toEqual([]);
    expect(acc.feed("lo\"}}]}\n\ndata: {bad json}\n")).toEqual(["Hello"]);
    expect(acc.feed('data: {"choices":[{"delta":{"content":" world"}}]}\n\n')).toEqual([" world"]);
    expect(acc.feed('data: {"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n')).toEqual([]);
    expect(acc.usage()).toEqual({ prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
    expect(acc.content()).toBe("Hello world");
    expect(acc.isDone()).toBe(false);
    expect(acc.feed("data: [DONE]\n")).toEqual([]);
    expect(acc.isDone()).toBe(true);
    expect(acc.feed('data: {"choices":[{"delta":{"content":"late"}}]}\n')).toEqual([]);
    expect(acc.content()).toBe("Hello world");
  });

  it("supports non-streaming message fallback and flushes a trailing line", () => {
    const acc = createSseChatAccumulator();
    expect(acc.feed('data: {"choices":[{"message":{"content":"only"}}]}')).toEqual([]);
    expect(acc.finish()).toEqual(["only"]);
    expect(acc.content()).toBe("only");
  });
});

describe("consumeSseResponseBody", () => {
  function bodyFrom(chunks: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
  }

  it("streams content deltas with accumulated text and returns raw usage", async () => {
    const events: Array<{ delta: string; accumulated: string }> = [];
    const result = await consumeSseResponseBody(
      bodyFrom([
        'data: {"choices":[{"delta":{"content":"A"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"B"}}]}\n\n',
        'data: {"usage":{"total_tokens":9}}\n\ndata: [DONE]\n\n',
      ]),
      (delta, accumulated) => events.push({ delta, accumulated })
    );
    expect(events).toEqual([
      { delta: "A", accumulated: "A" },
      { delta: "B", accumulated: "AB" },
    ]);
    expect(result).toEqual({ content: "AB", usage: { total_tokens: 9 } });
  });

  it("rejects with AbortError and cancels when the signal fires mid-stream", async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')
        );
      },
    });
    const promise = consumeSseResponseBody(
      stream,
      () => controller.abort(),
      { signal: controller.signal }
    );
    await expect(promise).rejects.toThrow(/Aborted/);
  });
});
