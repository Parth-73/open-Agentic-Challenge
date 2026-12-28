export const config = {
  runtime: "edge",
};

const UPSTREAM_ORIGIN = "https://integrate.api.nvidia.com";
const MAX_BODY_BYTES = 1_000_000;

/**
 * Endpoints the BYOK client is allowed to reach through this proxy.
 * Keeping this an allowlist prevents the Edge Function from becoming an
 * open relay for arbitrary NVIDIA API paths.
 */
const ALLOWED_PATHS: Record<string, string[]> = {
  "/v1/chat/completions": ["POST"],
  "/v1/models": ["GET"],
};

function extractUpstreamPath(pathname: string): string | null {
  // Vercel rewrites /nvidia-api/* to /api/nvidia/*, so the Edge Function can
  // observe either prefix. Local/dev requests use /nvidia-api/*.
  let rest: string;
  if (pathname.startsWith("/nvidia-api")) {
    rest = pathname.slice("/nvidia-api".length);
  } else if (pathname.startsWith("/api/nvidia")) {
    rest = pathname.slice("/api/nvidia".length);
  } else {
    return null;
  }
  const normalized = `/v1${rest.startsWith("/") ? rest : `/${rest}`}`;
  if (normalized.includes("..") || normalized.includes("//")) return null;
  return normalized;
}

function copyForwardedResponseHeader(source: Headers, target: Headers, name: string): void {
  const value = source.get(name);
  if (value) target.set(name, value);
}

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const upstreamPath = extractUpstreamPath(url.pathname);

  if (!upstreamPath) {
    return new Response(JSON.stringify({ error: "Unsupported proxy path" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }

  const allowedMethods = ALLOWED_PATHS[upstreamPath];
  if (!allowedMethods) {
    return new Response(JSON.stringify({ error: "Endpoint not allowed through proxy" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }

  if (!allowedMethods.includes(request.method.toUpperCase())) {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "content-type": "application/json", allow: allowedMethods.join(", ") },
    });
  }

  const headers = new Headers();
  const auth = request.headers.get("authorization");
  if (auth) headers.set("authorization", auth);
  headers.set("content-type", request.headers.get("content-type") ?? "application/json");
  headers.set("accept", request.headers.get("accept") ?? "application/json");

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ error: "Request body too large" }), {
        status: 413,
        headers: { "content-type": "application/json" },
      });
    }
    const raw = await request.arrayBuffer();
    if (raw.byteLength > MAX_BODY_BYTES) {
      return new Response(JSON.stringify({ error: "Request body too large" }), {
        status: 413,
        headers: { "content-type": "application/json" },
      });
    }
    body = raw;
  }

  const upstreamUrl = `${UPSTREAM_ORIGIN}${upstreamPath}${url.search}`;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body,
    });

    const responseHeaders = new Headers();
    responseHeaders.set(
      "content-type",
      upstreamRes.headers.get("content-type") ?? "application/json"
    );
    for (const name of ["retry-after", "x-request-id"]) {
      copyForwardedResponseHeader(upstreamRes.headers, responseHeaders, name);
    }
    for (const [name, value] of upstreamRes.headers.entries()) {
      if (/^(x-ratelimit-|ratelimit-)/i.test(name)) {
        responseHeaders.set(name, value);
      }
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upstream request failed";
    return new Response(JSON.stringify({ error: `Upstream proxy error: ${message}` }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
}
