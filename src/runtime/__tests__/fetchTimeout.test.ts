import { describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, RequestTimeoutError } from "../fetchTimeout";

describe("fetchWithTimeout", () => {
  it("resolves normally when the request completes in time", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 })) as unknown as typeof fetch;
    const res = await fetchWithTimeout(fetchImpl, "https://example.test", {}, 100);
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("throws RequestTimeoutError when the request exceeds timeoutMs", async () => {
    const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      })) as unknown as typeof fetch;

    await expect(fetchWithTimeout(fetchImpl, "https://example.test/slow", {}, 10)).rejects.toBeInstanceOf(
      RequestTimeoutError
    );
  });

  it("rejects immediately when the outer signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => new Response("ok")) as unknown as typeof fetch;

    await expect(
      fetchWithTimeout(fetchImpl, "https://example.test", {}, 100, controller.signal)
    ).rejects.toThrow(/Aborted/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("aborts the underlying request when the outer signal fires", async () => {
    const controller = new AbortController();
    const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      })) as unknown as typeof fetch;

    const promise = fetchWithTimeout(fetchImpl, "https://example.test", {}, 5000, controller.signal);
    controller.abort();
    await expect(promise).rejects.toThrow(/Aborted/);
  });
});
