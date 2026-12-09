import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type { AuditEntry, AuditIntegrityState } from "../shared/types.js";
import { sanitizeSingleLineText } from "./allowlist.js";

const GENESIS_HASH = "GENESIS";
const MAX_AUDIT_BYTES = 2 * 1024 * 1024; // 2 MiB active file before rotation
const MAX_ROTATED_FILES = 5;

const writeQueues = new Map<string, Promise<unknown>>();

function enqueueAuditWrite<T>(stateDir: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeQueues.get(stateDir) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  writeQueues.set(
    stateDir,
    next.catch(() => undefined),
  );
  return next;
}

export function computeAuditHash(
  prevHash: string,
  entry: Omit<AuditEntry, "hash" | "prevHash">,
): string {
  const canonical = JSON.stringify({
    seq: entry.seq ?? 0,
    timestamp: entry.timestamp,
    actor: entry.actor,
    action: entry.action,
    target: entry.target,
    ok: entry.ok,
    detail: entry.detail,
    prevHash,
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function parseRawAuditContent(raw: string): {
  entries: AuditEntry[];
  integrity: AuditIntegrityState;
} {
  const entries: AuditEntry[] = [];
  let corruptedLines = 0;
  let verifiedChainRecords = 0;
  let chainValid = true;
  let expectedPrevHash: string | null = null;
  let lastHash: string | null = null;

  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj: AuditEntry;
    try {
      const parsed = JSON.parse(line) as unknown;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        typeof (parsed as AuditEntry).timestamp !== "string" ||
        typeof (parsed as AuditEntry).actor !== "string" ||
        typeof (parsed as AuditEntry).action !== "string"
      ) {
        corruptedLines++;
        continue;
      }
      obj = parsed as AuditEntry;
    } catch {
      corruptedLines++;
      continue;
    }

    entries.push(obj);

    // Hash-chain verification (legacy unhashed entries before hash-chaining stay legible)
    if (typeof obj.hash === "string" && typeof obj.prevHash === "string") {
      if (expectedPrevHash !== null && obj.prevHash !== expectedPrevHash) {
        chainValid = false;
      }
      const recomputed = computeAuditHash(obj.prevHash, {
        seq: obj.seq,
        timestamp: obj.timestamp,
        actor: obj.actor,
        action: obj.action,
        target: obj.target,
        ok: obj.ok,
        detail: obj.detail,
      });
      if (recomputed !== obj.hash) {
        chainValid = false;
      } else {
        verifiedChainRecords++;
      }
      expectedPrevHash = obj.hash;
      lastHash = obj.hash;
    } else if (expectedPrevHash !== null) {
      // Unhashed record appeared after hash-chaining began -> tamper/corruption signal
      chainValid = false;
    }
  }

  let status: AuditIntegrityState["status"] = "ok";
  if (!chainValid) {
    status = "tampered";
  } else if (corruptedLines > 0) {
    status = "degraded";
  }

  return {
    entries,
    integrity: {
      status,
      totalRecords: entries.length,
      verifiedChainRecords,
      corruptedLines,
      chainValid,
      lastHash,
    },
  };
}

async function ensureSecureStateDir(stateDir: string): Promise<void> {
  await fsp.mkdir(stateDir, { recursive: true, mode: 0o750 });
  try {
    await fsp.chmod(stateDir, 0o750);
  } catch {
    // Non-POSIX filesystems (Windows dev) ignore chmod
  }
}

async function rotateIfNeeded(stateDir: string, filePath: string, lastHash: string): Promise<string | null> {
  try {
    const st = await fsp.stat(filePath);
    if (st.size < MAX_AUDIT_BYTES) return null;

    for (let i = MAX_ROTATED_FILES - 1; i >= 1; i--) {
      const src = path.join(stateDir, `audit.${i}.jsonl`);
      const dst = path.join(stateDir, `audit.${i + 1}.jsonl`);
      try {
        await fsp.rename(src, dst);
      } catch {
        // archive slot does not exist yet
      }
    }
    await fsp.rename(filePath, path.join(stateDir, "audit.1.jsonl"));
    return lastHash;
  } catch {
    return null;
  }
}

export async function loadAuditState(stateDir: string): Promise<{
  entries: AuditEntry[];
  integrity: AuditIntegrityState;
}> {
  const filePath = path.join(stateDir, "audit.jsonl");
  try {
    const raw = await fsp.readFile(filePath, "utf8");
    const parsed = parseRawAuditContent(raw);
    return {
      entries: parsed.entries.slice(-60).reverse(),
      integrity: parsed.integrity,
    };
  } catch {
    return {
      entries: [],
      integrity: {
        status: "ok",
        totalRecords: 0,
        verifiedChainRecords: 0,
        corruptedLines: 0,
        chainValid: true,
        lastHash: null,
      },
    };
  }
}

export function appendTamperEvidentAudit(
  stateDir: string,
  input: Omit<AuditEntry, "seq" | "prevHash" | "hash">,
): Promise<{ entries: AuditEntry[]; integrity: AuditIntegrityState }> {
  return enqueueAuditWrite(stateDir, async () => {
    const filePath = path.join(stateDir, "audit.jsonl");
    await ensureSecureStateDir(stateDir);

    let prevEntries: AuditEntry[] = [];
    let currentPrevHash = GENESIS_HASH;
    let nextSeq = 1;

    try {
      const raw = await fsp.readFile(filePath, "utf8");
      const parsed = parseRawAuditContent(raw);
      prevEntries = parsed.entries;
      const tail = prevEntries[prevEntries.length - 1];
      if (tail) {
        currentPrevHash = tail.hash || GENESIS_HASH;
        nextSeq = (tail.seq ?? prevEntries.length) + 1;
      }
    } catch {
      // Fresh audit file
    }

    const rotatedFromHash = await rotateIfNeeded(stateDir, filePath, currentPrevHash);
    if (rotatedFromHash) {
      prevEntries = [];
      currentPrevHash = rotatedFromHash;
    }

    const cleanEntry: Omit<AuditEntry, "hash"> = {
      seq: nextSeq,
      timestamp: input.timestamp,
      actor: sanitizeSingleLineText(input.actor, 120),
      action: sanitizeSingleLineText(input.action, 80),
      target: sanitizeSingleLineText(input.target, 160),
      ok: Boolean(input.ok),
      detail: sanitizeSingleLineText(input.detail, 240),
      prevHash: currentPrevHash,
    };
    const hash = computeAuditHash(currentPrevHash, cleanEntry);
    const fullRecord: AuditEntry = { ...cleanEntry, hash };

    const handle = await fsp.open(filePath, "a", 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(fullRecord)}\n`, "utf8");
    } finally {
      await handle.close();
    }
    try {
      await fsp.chmod(filePath, 0o600);
    } catch {
      // Ignore on Windows
    }

    return loadAuditState(stateDir);
  });
}
