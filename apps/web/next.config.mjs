import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { URL } from "node:url";
import { config as loadEnv } from "dotenv";
import { withSentryConfig } from "@sentry/nextjs/config";

const webDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceDirectory = path.resolve(webDirectory, "../..");

loadEnv({ path: path.join(workspaceDirectory, ".env"), quiet: true });
loadEnv({ path: path.join(workspaceDirectory, ".env.sentry-build-plugin"), quiet: true });

const isWindows = process.platform === "win32";
const isDevelopment = process.env.NODE_ENV === "development";

// Pin the output tracing root to the monorepo root so Next.js does not
// auto-detect a stray lockfile in the parent directory (e.g. /root/package-lock.json
// when the PM2 process is launched from /root instead of /root/ecomm).
const outputFileTracingRoot = process.env.NEXT_OUTPUT_FILE_TRACING_ROOT
  ? path.resolve(process.env.NEXT_OUTPUT_FILE_TRACING_ROOT)
  : workspaceDirectory;
const defaultDevWebUrl = "http://192.168.1.2:3000";
const localHostnames = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
const allowedDevOrigins = resolveAllowedDevOrigins();
const appEnvironment = process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV;
const sentryEnabled = appEnvironment !== "development" || process.env.NEXT_PUBLIC_ENABLE_SENTRY === "true";
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

const apiOrigin = originFromUrl(process.env.NEXT_PUBLIC_API_URL);
const imageRemotePatterns = buildImageRemotePatterns();

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot,
  ...(process.env.NEXT_DEPLOYMENT_ID?.trim() ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID.trim() } : {}),
  allowedDevOrigins,
  poweredByHeader: false,
  compress: true,
  env: {
    // Public mirror of the backend B2B_ORDER_TO_CASH_V2_ENABLED. Falls back
    // to the backend value when NEXT_PUBLIC_B2B_ORDER_TO_CASH_V2_ENABLED is
    // not set, so deployments only need to override it explicitly to diverge.
    NEXT_PUBLIC_B2B_ORDER_TO_CASH_V2_ENABLED:
      process.env.NEXT_PUBLIC_B2B_ORDER_TO_CASH_V2_ENABLED
      ?? process.env.B2B_ORDER_TO_CASH_V2_ENABLED
      ?? "false",
  },
  experimental: {
    ...(isWindows ? { workerThreads: true } : {}),
    optimizePackageImports: [
      "lucide-react",
      "@headlessui/react",
      "@tanstack/react-query",
      "recharts",
    ],
  },
  images: {
    remotePatterns: imageRemotePatterns,
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 2592000,
    imageSizes: [16, 32, 48, 64, 96, 128, 200, 256, 320, 384],
  },
  serverExternalPackages: ["exceljs", "unzipper"],
  transpilePackages: [
    "@indihub/config",
    "@indihub/shared-types",
    "@indihub/ui",
    "@indihub/validators",
  ],
  async redirects() {
    return [
      {
        source: "/login",
        destination: "/sign-in",
        permanent: false,
      },
      {
        source: "/register",
        destination: "/sign-up",
        permanent: false,
      },
      {
        source: "/signin",
        destination: "/sign-in",
        permanent: false,
      },
      {
        source: "/signup",
        destination: "/sign-up",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/brand/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/icon.svg",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-XSS-Protection",
            value: "0",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};

const sentryNextConfig = sentryEnabled
  ? withWebWorkingDirectory(() =>
      withSentryConfig(nextConfig, {
        org: process.env.SENTRY_ORG ?? "demo-n0b",
        project: process.env.SENTRY_PROJECT ?? "javascript-nextjs",
        ...(sentryAuthToken ? { authToken: sentryAuthToken, widenClientFileUpload: true } : {}),
        tunnelRoute: "/_1hi/relay",
        hideSourceMaps: true,
        silent: !process.env.CI || !sentryAuthToken,
      }),
    )
  : nextConfig;

export default sentryNextConfig;

function withWebWorkingDirectory(callback) {
  const originalWorkingDirectory = process.cwd();

  if (path.resolve(originalWorkingDirectory) === path.resolve(webDirectory)) {
    return callback();
  }

  try {
    process.chdir(webDirectory);
    return callback();
  } finally {
    process.chdir(originalWorkingDirectory);
  }
}

function buildImageRemotePatterns() {
  const configuredOrigins = [
    apiOrigin,
    "https://images.unsplash.com",
    "https://ik.imagekit.io",
    ...(isDevelopment ? ["https://example.com"] : []),
    ...parseCsvOrigins(process.env.NEXT_PUBLIC_IMAGE_REMOTE_ORIGINS),
  ];

  return configuredOrigins
    .map((origin) => {
      try {
        const url = new URL(origin);
        return {
          protocol: url.protocol.replace(":", ""),
          hostname: url.hostname,
          ...(url.pathname && url.pathname !== "/" ? { pathname: `${url.pathname.replace(/\/$/, "")}/**` } : {}),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function resolveAllowedDevOrigins() {
  const origins = [
    process.env.NEXT_PUBLIC_WEB_URL ?? defaultDevWebUrl,
    ...(process.env.API_CORS_ORIGINS?.split(",") ?? []),
  ];

  return [
    ...new Set(
      origins
        .map((origin) => hostnameFromOrigin(origin))
        .filter((hostname) => hostname && !localHostnames.has(hostname)),
    ),
  ];
}

function hostnameFromOrigin(origin) {
  const value = origin?.trim().replace(/^["']|["']$/g, "");
  if (!value || value === "*") {
    return null;
  }

  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

function originFromUrl(value) {
  const normalizedValue = value?.trim().replace(/^["']|["']$/g, "");
  if (!normalizedValue) {
    return null;
  }

  try {
    return new URL(normalizedValue).origin;
  } catch {
    return null;
  }
}

function parseCsvOrigins(value) {
  return uniqueNonEmpty(
    value
      ?.split(",")
      .map((item) => originFromUrl(item) ?? item.trim().replace(/^["']|["']$/g, "")) ?? [],
  );
}

function uniqueNonEmpty(values) {
  return [
    ...new Set(
      values
        .map((value) => (typeof value === "string" ? value.trim() : value))
        .filter(Boolean),
    ),
  ];
}
