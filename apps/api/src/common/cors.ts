import type { IncomingMessage } from "node:http";

const DEFAULT_CORS_ORIGINS = "https://1handindia.com,https://www.1handindia.com,https://api.1handindia.com";
const DEFAULT_WS_MAX_HTTP_BUFFER_SIZE = 128 * 1024;

type CorsOriginCallback = (error: Error | null, allow?: boolean) => void;
type SocketAllowRequestCallback = (error: string | null | undefined, success: boolean) => void;

/**
 * Builds Express CORS options enforcing the configured origin allowlist.
 */
export function createCorsOptions(env: NodeJS.ProcessEnv = process.env) {
  return {
    credentials: true,
    maxAge: 86_400,
    origin(origin: string | undefined, callback: CorsOriginCallback) {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (isCorsOriginAllowed(origin, env)) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
  };
}

/**
 * Builds shared Socket.IO gateway options enforcing the HTTP origin whitelist and a 128 KB frame cap.
 */
export function createWebSocketGatewayOptions(
  namespace: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  return {
    namespace,
    cors: createCorsOptions(env),
    maxHttpBufferSize: DEFAULT_WS_MAX_HTTP_BUFFER_SIZE,
    allowRequest(request: IncomingMessage, callback: SocketAllowRequestCallback) {
      const originHeader = request.headers.origin;
      const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
      if (origin && !isCorsOriginAllowed(origin, env)) {
        callback("Origin not allowed.", false);
        return;
      }

      callback(null, true);
    },
  };
}

/**
 * Checks whether an HTTP/WebSocket Origin header is permitted by env configuration.
 */
export function isCorsOriginAllowed(origin: string, env: NodeJS.ProcessEnv = process.env) {
  const allowedOrigins = parseCorsOrigins(env.API_CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS);
  return allowedOrigins.has(origin) || (!isProductionLike(env) && isPrivateNetworkOrigin(origin));
}

/**
 * Parses a comma-separated CORS origin string into a normalized Set.
 */
export function parseCorsOrigins(value: string) {
  return new Set(
    value
      .split(",")
      .map((origin) => origin.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean),
  );
}

function isProductionLike(env: NodeJS.ProcessEnv) {
  return env.NODE_ENV === "production"
    || env.INDIHUB_PRODUCTION === "true"
    || env.INDIHUB_ENV === "production";
}

function isPrivateNetworkOrigin(origin: string) {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }

  const hostname = url.hostname.toLowerCase();
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.startsWith("10.") ||
    hostname.startsWith("192.168.") ||
    isPrivate172Address(hostname)
  );
}

function isPrivate172Address(hostname: string) {
  const match = /^172\.(\d{1,2})\./.exec(hostname);
  if (!match) {
    return false;
  }

  const secondOctet = Number(match[1]);
  return secondOctet >= 16 && secondOctet <= 31;
}
