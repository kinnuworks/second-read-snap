import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { EngineResult, Household, SandboxRun } from "./types";

/**
 * Runs the rules engine (engine/budget.py with PolicyEngine-US) inside a sandbox and
 * returns its JSON. The engine never runs in the web server itself, and there is no
 * fallback: if the sandbox can't run, the check fails and says why.
 *
 * Loading PolicyEngine takes about a minute, so each sandbox keeps one engine process
 * (engine/serve.py) loaded and takes cases through a folder. Each case file is deleted
 * as soon as the engine reads it.
 */

export const ENGINE_VERSION = "2.222.14";
const ENGINE_DIR = path.join(process.cwd(), "engine");
// The Python that runs the engine: our own environment if setup made one, else the system's.
const PY = (base: string) => `$( [ -x ${base}/py/bin/python ] && echo ${base}/py/bin/python || command -v python || command -v python3 )`;
// With Python 3.10 or newer, pip installs the engine; an older system Python (Amazon Linux's 3.9)
// gets a Python 3.12 environment from uv first.
const INSTALL = (base: string) =>
  `P=${PY(base)}; if [ -n "$P" ] && "$P" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null; then ` +
  `"$P" -m pip install --quiet --no-cache-dir policyengine-us==${ENGINE_VERSION}; else ` +
  `(command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh >/dev/null) && export PATH="$HOME/.local/bin:$PATH" && ` +
  `uv venv --quiet -p 3.12 ${base}/py && uv pip install --quiet -p ${base}/py/bin/python policyengine-us==${ENGINE_VERSION}; fi`;

export class SandboxError extends Error {}

type ExecResult = { exitCode: number; stdout: string; stderr: string };
type Exec = (command: string, timeoutSeconds: number) => Promise<ExecResult>;

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

function engineBundle(base = "/opt/sr") {
  const files = ["budget.py", "standards.json", "serve.py"].map((n) => [n, readFileSync(path.join(ENGINE_DIR, n), "utf8")] as const);
  const hash = createHash("sha256").update(ENGINE_VERSION + JSON.stringify(files)).digest("hex").slice(0, 12);
  return { files, hash, base, dir: `${base}/${hash}`, queue: `/tmp/sr/q-${hash}` };
}

// Where the engine lives in each sandbox: /opt/sr when we can write there (root), else under $HOME.
const bases = new Map<string, string>();
async function baseFor(exec: Exec, where: string): Promise<string> {
  let base = bases.get(where);
  if (!base) {
    const r = await exec(`(mkdir -p /opt/sr 2>/dev/null && [ -w /opt/sr ] && echo /opt/sr) || (mkdir -p "$HOME/.sr" && echo "$HOME/.sr")`, 30);
    base = r.stdout.trim().split("\n").pop() || "/opt/sr";
    bases.set(where, base);
  }
  return base;
}

// One setup at a time per sandbox: concurrent first requests wait for the same worker
// instead of each starting their own.
const setups = new Map<string, Promise<void>>();
function ensureWorker(exec: Exec, where: string): Promise<void> {
  let p = setups.get(where);
  if (!p) {
    p = startWorker(exec, where).finally(() => setups.delete(where));
    setups.set(where, p);
  }
  return p;
}

/** Installs the engine if needed, writes this version's files and starts its worker; returns once it is loaded. */
async function startWorker(exec: Exec, where: string): Promise<void> {
  const b = engineBundle(await baseFor(exec, where));
  const alive = `[ -e ${b.queue}/READY ] && kill -0 $(cat ${b.queue}/READY) 2>/dev/null`;
  const up = await exec(`${alive} && echo UP || echo DOWN`, 30);
  if (up.stdout.includes("UP")) return;

  const probe = await exec(`${PY(b.base)} -c "from policyengine_us import Simulation" 2>&1 | tail -1`, 280);
  if (probe.exitCode !== 0 || probe.stdout.trim() !== "") {
    const r = await exec(INSTALL(b.base), 600);
    if (r.exitCode !== 0) throw new SandboxError(`engine install failed in ${where}: ${r.stderr.slice(-400)}`);
  }
  const write = b.files.map(([n, c]) => `echo ${b64(c)} | base64 -d > ${b.dir}/${n}`).join(" && ");
  const start = await exec(
    `(pkill -f '${b.base}/.*/serve.py' || true) && mkdir -p ${b.dir} && ${write} && rm -rf ${b.queue} && mkdir -p ${b.queue} && ` +
      `(nohup setsid ${PY(b.base)} ${b.dir}/serve.py ${b.queue} > ${b.queue}.log 2>&1 < /dev/null &) && ` +
      `for i in $(seq 480); do [ -e ${b.queue}/READY ] && break; sleep 0.5; done; ` +
      `[ -e ${b.queue}/READY ] && echo READY || (tail -20 ${b.queue}.log; exit 1)`,
    280,
  );
  if (start.exitCode !== 0 || !start.stdout.includes("READY")) {
    throw new SandboxError(`engine worker did not start in ${where}: ${(start.stdout + start.stderr).slice(-600)}`);
  }
}

async function runCase(exec: Exec, h: Household, where: string): Promise<EngineResult> {
  const b = engineBundle(await baseFor(exec, where));
  const id = Math.random().toString(36).slice(2, 10);
  const r = await exec(
    `echo ${b64(JSON.stringify(h))} | base64 -d > ${b.queue}/${id}.in && mv ${b.queue}/${id}.in ${b.queue}/${id}.json && ` +
      `for i in $(seq 1200); do [ -e ${b.queue}/${id}.out ] && break; sleep 0.05; done; ` +
      `cat ${b.queue}/${id}.out && rm -f ${b.queue}/${id}.out`,
    90,
  );
  if (r.exitCode !== 0) throw new SandboxError(`engine gave no answer (exit ${r.exitCode}): ${r.stderr.slice(-400)}`);
  let out: { ok: boolean; result?: EngineResult; error?: string };
  try {
    out = JSON.parse(r.stdout.trim());
  } catch {
    throw new SandboxError(`engine answer was not JSON: ${r.stdout.slice(-300)}`);
  }
  if (!out.ok || !out.result) throw new SandboxError(`engine error: ${out.error}`);
  return out.result;
}

// ---------- BoxLite: a local microVM on this machine (local mode) ----------

type BoxLike = { exec(cmd: string, ...args: string[]): Promise<ExecResult>; id: string };
let boxRuntime: NonNullable<import("@boxlite-ai/boxlite").SimpleBoxOptions["runtime"]> | null = null;
let boxPromise: Promise<{ box: BoxLike; exec: Exec; network: string }> | null = null;

// Local mode with no network: BOXLITE_ROOTFS points at the engine image (engine/Dockerfile,
// as an OCI layout), so nothing is installed at run time and the box's outbound network is off.
const OFFLINE_ROOTFS = process.env.BOXLITE_ROOTFS;
const EGRESS_PROBE = `python -c "import socket; socket.create_connection(('1.1.1.1', 443), 3)" 2>/dev/null && echo REACHED || echo BLOCKED`;

async function boxlite() {
  if (!boxPromise) {
    boxPromise = (async () => {
      const { SimpleBox, getJsBoxlite } = await import("@boxlite-ai/boxlite");
      // BOXLITE_HOME gives this server its own BoxLite folder, so a second server (the public one)
      // can run beside a dev server; BoxLite lets one process use a folder at a time.
      // One runtime per process: a retry after a failed box start must reuse it, or BoxLite refuses
      // the second runtime on the same folder.
      const home = process.env.BOXLITE_HOME;
      if (home && !boxRuntime) boxRuntime = new (getJsBoxlite())({ homeDir: home }) as unknown as NonNullable<typeof boxRuntime>;
      const runtime = boxRuntime ?? undefined;
      const box = new SimpleBox({
        ...(runtime ? { runtime } : {}),
        ...(OFFLINE_ROOTFS
          ? {
              name: "second-read-engine-offline",
              rootfsPath: OFFLINE_ROOTFS,
              network: { outbound: { mode: "disabled" as const }, inbound: { mode: "disabled" as const } },
            }
          : { name: "second-read-engine-2222", image: "python:3.12-slim" }),
        memoryMib: 4096,
        diskSizeGb: 8,
        reuseExisting: true,
        autoRemove: false,
        // Keep the box (and its loaded engine) running when the web server restarts.
        detach: true,
      }) as unknown as BoxLike;
      const exec: Exec = (c) => box.exec("sh", "-c", c);
      // Check the network setting from inside the box instead of trusting the option.
      const probe = await exec(EGRESS_PROBE, 30);
      const reached = probe.stdout.includes("REACHED");
      if (OFFLINE_ROOTFS && reached) throw new SandboxError("local mode: the box reached the internet with outbound network set to off");
      const network = reached ? "outbound network on" : "outbound network off (checked: a connection from inside the box to 1.1.1.1:443 failed)";
      return { box, exec, network };
    })().catch((e) => {
      boxPromise = null;
      throw e;
    });
  }
  return boxPromise;
}

async function runBoxlite(h: Household): Promise<SandboxRun> {
  const t = Date.now();
  const { box, exec, network } = await boxlite();
  await ensureWorker(exec, "BoxLite");
  const result = await runCase(exec, h, "BoxLite");
  return { backend: "boxlite", sandbox_id: box.id, provider: "BoxLite microVM (local)", network, seconds: (Date.now() - t) / 1000, result };
}

// ---------- Sandcovery: a cloud sandbox routed across providers ----------

const SC_BASE = process.env.SANDCOVERY_BASE_URL ?? "https://www.sandcovery.com";

async function sc(pathname: string, init: RequestInit & { json?: unknown } = {}) {
  const key = process.env.SANDCOVERY_API_KEY;
  if (!key) throw new SandboxError("SANDCOVERY_API_KEY is not set");
  const res = await fetch(`${SC_BASE}/api/v1${pathname}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers ?? {}) },
    body: init.json === undefined ? init.body : JSON.stringify(init.json),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new SandboxError(`Sandcovery ${init.method ?? "GET"} ${pathname} answered ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

// No image by default: the provider's own Linux, so routing can pick any provider (Amazon EC2,
// which backs trial and free capacity, can't run a custom image). The worker brings its own Python.
const SC_IMAGE = process.env.SANDCOVERY_IMAGE || null;

type ScSandbox = { id: string; status?: string; image?: string | null; provider?: string; slug?: string; expires_at?: string };

const scExec =
  (id: string): Exec =>
  async (command, timeoutSeconds) => {
    const r = await sc(`/sandboxes/${id}/exec`, { method: "POST", json: { command, timeout_seconds: Math.min(timeoutSeconds, 290) } });
    return { exitCode: r.exit_code, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  };

/** A running engine sandbox from our image with time left, or a new one. */
// One lookup-or-create at a time per server instance, so a burst of cold requests makes one sandbox.
let warming: Promise<{ id: string; provider?: string }> | null = null;
function warmSandbox(): Promise<{ id: string; provider?: string }> {
  if (!warming) warming = findOrCreateSandbox().finally(() => (warming = null));
  return warming;
}

async function findOrCreateSandbox(): Promise<{ id: string; provider?: string }> {
  const list = await sc(`/sandboxes`);
  const items: ScSandbox[] = list.data ?? [];
  const soon = Date.now() + 5 * 60 * 1000;
  const found = items.find((s) => (s.image ?? null) === SC_IMAGE && s.status === "running" && (!s.expires_at || Date.parse(s.expires_at) > soon));
  if (found) return { id: found.id, provider: found.provider ?? found.slug };
  const created: ScSandbox = await sc(`/sandboxes`, {
    method: "POST",
    json: { ...(SC_IMAGE ? { image: SC_IMAGE } : {}), slug: process.env.SANDCOVERY_SLUG ?? "sandcovery/2x4", ttl_seconds: Number(process.env.SANDCOVERY_TTL ?? 21600) },
  });
  return { id: created.id, provider: created.provider ?? created.slug };
}

async function runSandcovery(h: Household): Promise<SandboxRun> {
  const t = Date.now();
  const { id, provider } = await warmSandbox();
  const exec = scExec(id);
  await ensureWorker(exec, `Sandcovery sandbox ${id}`);
  const result = await runCase(exec, h, `Sandcovery sandbox ${id}`);
  return { backend: "sandcovery", sandbox_id: id, provider, seconds: (Date.now() - t) / 1000, result };
}

export function backendName(): "sandcovery" | "boxlite" {
  const b = process.env.SANDBOX_BACKEND ?? (process.env.SANDCOVERY_API_KEY ? "sandcovery" : "boxlite");
  if (b !== "sandcovery" && b !== "boxlite") throw new SandboxError(`unknown SANDBOX_BACKEND ${b}`);
  return b;
}

export async function runEngine(h: Household): Promise<SandboxRun> {
  return backendName() === "sandcovery" ? runSandcovery(h) : runBoxlite(h);
}
