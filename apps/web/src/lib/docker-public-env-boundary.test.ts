import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dockerfileWeb = readFileSync(new URL("../../../../Dockerfile.web", import.meta.url), "utf8");
const dockerfileApi = readFileSync(new URL("../../../../Dockerfile.api", import.meta.url), "utf8");
const dockerfileWorker = readFileSync(new URL("../../../../Dockerfile.worker", import.meta.url), "utf8");
const deployScript = readFileSync(new URL("../../../../scripts/deploy/deploy-blue-green.sh", import.meta.url), "utf8");
const compose = readFileSync(new URL("../../../../docker-compose.yml", import.meta.url), "utf8");
const composeProd = readFileSync(new URL("../../../../docker-compose.prod.yml", import.meta.url), "utf8");
const composeMonitoring = readFileSync(
  new URL("../../../../deploy/monitoring/docker-compose.monitoring.yml", import.meta.url),
  "utf8",
);
const lokiConfig = readFileSync(
  new URL("../../../../deploy/monitoring/loki/loki.yml", import.meta.url),
  "utf8",
);
const promtailConfig = readFileSync(
  new URL("../../../../deploy/monitoring/promtail/promtail.yml", import.meta.url),
  "utf8",
);
const postgresDatasourceConfig = readFileSync(
  new URL("../../../../deploy/monitoring/grafana/provisioning/datasources/postgres.yml", import.meta.url),
  "utf8",
);
const dockerignore = readFileSync(new URL("../../../../.dockerignore", import.meta.url), "utf8");

describe("Docker public web environment boundary", () => {
  it("passes browser API settings at image build time without copying env files", () => {
    expect(dockerfileWeb).toContain("ARG NEXT_PUBLIC_API_URL");
    expect(dockerfileWeb).toContain("ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL");
    expect(compose).toContain("NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL:-https://api.1handindia.com}");
    expect(dockerignore).toContain("apps/*/.env");
    expect(dockerignore).toContain(".env.*");
  });

  it("never exposes backend secrets as Dockerfile.web build args", () => {
    const forbiddenBuildArgs = [
      "CLERK_SECRET_KEY",
      "DATABASE_URL",
      "RAZORPAY_KEY_SECRET",
      "RAZORPAY_WEBHOOK_SECRET",
      "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY",
      "SENTRY_AUTH_TOKEN",
      "ADMIN_SESSION_SECRET",
      "REDIS_PASSWORD",
      "REDIS_URL",
    ];
    for (const secretName of forbiddenBuildArgs) {
      expect(dockerfileWeb).not.toContain(`ARG ${secretName}`);
      expect(dockerfileWeb).not.toContain(`ENV ${secretName}`);
      expect(composeProd).not.toMatch(new RegExp(`^\\s+${secretName}:`, "m"));
    }
    expect(dockerfileWeb).toContain("--mount=type=secret,id=next_server_actions_encryption_key");
    expect(composeProd).toContain("next_server_actions_encryption_key:");
    expect(composeProd).toContain("environment: NEXT_SERVER_ACTIONS_ENCRYPTION_KEY");
  });

  it("runs db:generate before build and enforces non-root uid 1001 across all Dockerfiles", () => {
    for (const dockerfile of [dockerfileWeb, dockerfileApi, dockerfileWorker]) {
      expect(dockerfile).toContain("COPY patches/ ./patches/");
      expect(dockerfile).toContain("pnpm db:generate");
      expect(dockerfile).toContain("USER 1001:1001");
      expect(dockerfile).not.toContain("prisma migrate deploy");
    }
    expect(dockerfileWeb).toContain("/robots.txt");
    expect(dockerfileWeb).toContain("X-Forwarded-Proto");
    expect(dockerfileWeb).toContain("s.statusCode===200");
    expect(dockerfileWeb).toContain("WEB_HOST=localhost");
    expect(dockerfileWeb).toContain("NODE_OPTIONS=--dns-result-order=ipv4first");
    expect(dockerfileWeb).not.toContain("3002");
    expect(dockerfileApi).toContain("/api/health");
  });

  it("configures permanent blue/green host slots, storage mounts, and public build args in docker-compose.prod.yml", () => {
    expect(composeProd).toContain('network_mode: "host"');
    expect(composeProd).toContain('user: "1001:1001"');
    expect(composeProd).toContain("restart: unless-stopped");
    expect(composeProd).toContain('WEB_HOST: "localhost"');
    expect(composeProd).toContain('NODE_OPTIONS: "--dns-result-order=ipv4first"');
    expect(composeProd).toContain('API_PORT: "4001"');
    expect(composeProd).toContain('PORT: "3005"');
    expect(composeProd).toContain('API_PORT: "4002"');
    expect(composeProd).toContain('PORT: "3006"');
    expect(composeProd).toContain(":/app/storage");
    expect(composeProd).toContain(":/app/apps/api/storage");
    expect(composeProd).toContain("NEXT_PUBLIC_API_URL: ${NEXT_PUBLIC_API_URL:-https://api.1handindia.com}");
    expect(composeProd).toContain("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: ${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}");
    expect(composeProd).toContain("NEXT_DEPLOYMENT_ID: ${NEXT_DEPLOYMENT_ID:-}");
    expect(composeProd).toContain("network: ${DOCKER_BUILD_NETWORK:-default}");
    expect(composeProd).toContain('profiles: ["redis"]');
    expect(composeProd).toContain("container_name: indihub-redis");
    expect(composeProd).toContain("bind 127.0.0.1");
    expect(composeProd).toContain("maxmemory-policy noeviction");
    expect(dockerignore).toContain("shared");
    expect(deployScript).toContain("X-Forwarded-Proto: https");
    expect(deployScript).toContain('[[ "$status_primary" == "200" ]] && [[ "$status_proxy" == "200" ]]');
  });

  it("keeps the Prometheus/Grafana monitoring stack loopback-only and free of inline credentials", () => {
    expect(composeMonitoring).toContain('network_mode: "host"');
    expect(composeMonitoring).toContain("127.0.0.1:9091");
    expect(composeMonitoring).toContain("--listen_ip=127.0.0.1");
    expect(composeMonitoring).toContain("--web.listen-address=127.0.0.1:9100");
    expect(composeMonitoring).toContain("--collector.textfile.directory=/textfile");
    expect(composeMonitoring).toContain("--web.listen-address=127.0.0.1:9121");
    expect(composeMonitoring).toContain("--web.listen-address=127.0.0.1:9187");
    expect(composeMonitoring).toContain("--web.listen-address=127.0.0.1:9115");
    expect(composeMonitoring).toContain("loki:");
    expect(composeMonitoring).toContain("promtail:");
    expect(lokiConfig).toContain("http_listen_address: 127.0.0.1");
    expect(lokiConfig).toContain("grpc_listen_address: 127.0.0.1");
    expect(promtailConfig).toContain("http_listen_address: 127.0.0.1");
    expect(promtailConfig).toContain("http://127.0.0.1:3100/loki/api/v1/push");
    expect(postgresDatasourceConfig).toContain("url: ${GF_PG_HOST}");
    expect(postgresDatasourceConfig).toContain("user: ${GF_PG_USER}");
    expect(postgresDatasourceConfig).toContain("database: ${GF_PG_DATABASE}");
    expect(postgresDatasourceConfig).toContain("password: ${GF_PG_PASSWORD}");
    expect(composeMonitoring).toContain('GF_SERVER_HTTP_ADDR: "127.0.0.1"');
    expect(composeMonitoring).toContain('GF_SERVER_HTTP_PORT: "3040"');
    expect(composeMonitoring).toContain('GF_SERVER_DOMAIN: "grafana.1handindia.com"');
    expect(composeMonitoring).toContain('GF_SERVER_ROOT_URL: "https://grafana.1handindia.com"');
    expect(composeMonitoring).toContain('GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH: "/var/lib/grafana/dashboards/infra-docker.json"');
    expect(composeMonitoring).toContain('GF_AUTH_ANONYMOUS_ENABLED: "false"');
    expect(composeMonitoring).toContain('GF_USERS_ALLOW_SIGN_UP: "false"');
    expect(composeMonitoring).not.toContain("GF_SECURITY_ADMIN_PASSWORD:");
    expect(composeMonitoring).not.toContain("REDIS_PASSWORD:");
    expect(composeMonitoring).not.toContain("DATA_SOURCE_NAME:");
  });
});
