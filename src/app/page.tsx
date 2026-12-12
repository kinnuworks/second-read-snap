"use client";

import Link from "next/link";
import replay from "@/lib/replay.json";
import { useEffect, useMemo, useState } from "react";
import samples from "@/lib/samples.json";
import type { EngineResult, Finding } from "@/lib/types";
import { CostShare } from "@/components/CostShare";

const LINES: [string, string][] = [
  ["earned_income", "Earned income (monthly)"],
  ["unearned_income", "Unearned income"],
  ["gross_income", "Gross income"],
  ["earned_income_deduction", "20% earned income deduction"],
  ["standard_deduction", "Standard deduction"],
  ["dependent_care_deduction", "Dependent care deduction"],
  ["child_support_deduction", "Child support deduction"],
  ["medical_deduction", "Excess medical deduction"],
  ["utility_allowance", "Utility allowance"],
  ["excess_shelter_deduction", "Excess shelter deduction"],
  ["net_income", "Net income"],
  ["allotment", "Monthly allotment"],
];

type Sample = { id: string; title: string; note: string; worker: Record<string, number>; stub?: string };
type Stub = { name: string; media_type: string; data: string };

async function toStub(blob: Blob, name: string): Promise<Stub> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name, media_type: blob.type || "image/png", data: btoa(bin) };
}

interface CheckResponse {
  status?: "checked" | "missing_facts";
  error?: string;
  missing?: string[];
  household?: unknown;
  extraction?: { missing: string[]; model: string } | null;
  engine?: EngineResult;
  comparison?: { findings: Finding[]; allotment_difference: number | null; direction: string };
  sandbox?: { backend: string; id: string; provider?: string; network?: string; seconds: number };
  seconds?: number;
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const headline = replay.runs[replay.runs.length - 1];

export default function Home() {
  const list = samples as Sample[];
  const [sampleId, setSampleId] = useState(list[0]?.id ?? "");
  const [note, setNote] = useState(list[0]?.note ?? "");
  const [worker, setWorker] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(list[0]?.worker ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<CheckResponse | null>(null);
  const [decision, setDecision] = useState<string | null>(null);

  const [stubs, setStubs] = useState<Stub[]>([]);

  function load(id: string) {
    const s = list.find((x) => x.id === id);
    if (!s) return;
    setSampleId(id);
    setNote(s.note);
    setWorker(Object.fromEntries(Object.entries(s.worker).map(([k, v]) => [k, String(v)])));
    setStubs([]);
    if (s.stub) {
      const url = s.stub;
      fetch(url)
        .then((r) => r.blob())
        .then((b) => toStub(b, url.split("/").pop() ?? "stub"))
        .then((st) => setStubs([st]));
    }
    setRes(null);
    setDecision(null);
  }

  async function run() {
    setBusy(true);
    setRes(null);
    setDecision(null);
    try {
      const w: Record<string, number> = {};
      for (const [k, v] of Object.entries(worker)) if (v.trim() !== "" && !isNaN(Number(v))) w[k] = Number(v);
      const r = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note, worker: w, stubs: stubs.map(({ media_type, data }) => ({ media_type, data })) }) });
      setRes((await r.json()) as CheckResponse);
    } catch (e) {
      setRes({ error: `The request failed: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const s = q.get("sample");
    // Reads ?sample= once on load; the URL isn't known during server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (s) load(s);
    // A plain visit runs the first sample at once, so the first screen shows a real result, not an empty form.
    if (q.get("run") === "1" || window.location.search === "") setTimeout(() => document.getElementById("run")?.click(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const engineLines = useMemo(() => new Map((res?.engine?.lines ?? []).map((l) => [l.key, l])), [res]);
  const root = res?.comparison?.findings.find((f) => f.root);

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ marginBottom: 4 }}>Second Read</h1>
      <p style={{ marginTop: 0 }}>
        Every SNAP budget, rechecked by the rules before it&apos;s approved.{" "}
        <Link href="/replay">Test results: how often it finds a planted error in 400 held-out cases</Link>
      </p>
      <p data-testid="headline" style={{ marginTop: 0 }}>
        On the latest held-out test it found {headline.summary.ours_detection.replace("/", " of ")} planted budget errors with{" "}
        {headline.summary.ours_false_alarms.split("/")[0]} false alarms in {headline.summary.clean_cases} correct budgets; the same AI model reviewing on
        its own found {headline.summary.base_detection.replace("/", " of ")} and raised {headline.summary.base_false_alarms.split("/")[0]} false alarms.
        Back-test on seeded synthetic cases, not real users.
      </p>

      <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        <div>
          <label>
            Sample case{" "}
            <select value={sampleId} onChange={(e) => load(e.target.value)} data-testid="sample">
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <h2>Case note</h2>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={10} style={{ width: "100%" }} data-testid="note" />
          <div data-testid="stubs">
            <label>
              Pay stub photos (optional, up to 4){" "}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={async (e) => {
                  const files = Array.from(e.target.files ?? []).slice(0, 4);
                  setStubs(await Promise.all(files.map((f) => toStub(f, f.name))));
                }}
              />
            </label>
            {stubs.length > 0 && (
              <p>
                {stubs.length} pay stub{stubs.length > 1 ? "s" : ""} attached: {stubs.map((s) => s.name).join(", ")}
              </p>
            )}
            {stubs.map((s) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={s.name} src={`data:${s.media_type};base64,${s.data}`} alt={`Pay stub ${s.name}`} style={{ maxWidth: "100%", border: "1px solid #ccc" }} />
            ))}
          </div>
          <h2>Caseworker&apos;s budget</h2>
          <table>
            <tbody>
              {LINES.map(([k, label]) => (
                <tr key={k}>
                  <td>{label}</td>
                  <td>
                    <input value={worker[k] ?? ""} onChange={(e) => setWorker({ ...worker, [k]: e.target.value })} inputMode="decimal" size={10} data-testid={`w-${k}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <button id="run" onClick={run} disabled={busy || !note.trim()} data-testid="run">
              {busy ? "Running the rules in a sandbox…" : "Run second read"}
            </button>
          </p>
        </div>

        <div data-testid="result">
          {!res && !busy && <p>Pick a sample case or paste a case note and the caseworker&apos;s budget, then run the second read.</p>}
          {busy && <p>Reading the case note, then running the federal and state SNAP rules in a sandbox. The first run can take a minute while the sandbox starts.</p>}
          {res?.error && (
            <div role="alert" data-testid="error">
              <h2>The check could not run</h2>
              <p>{res.error}</p>
              <p>Nothing was approved. Try again, or check this budget by hand.</p>
            </div>
          )}
          {res?.status === "missing_facts" && (
            <div data-testid="missing">
              <h2>Not enough facts to check this budget</h2>
              <p>Second Read won&apos;t guess. Ask the caseworker for:</p>
              <ul>
                {res.missing?.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {res?.status === "checked" && res.comparison && (
            <div>
              {res.comparison.direction === "correct" && res.comparison.findings.length === 0 ? (
                <h2 data-testid="verdict">The budget matches the rules.</h2>
              ) : (
                <h2 data-testid="verdict">
                  {res.comparison.direction === "overpaid" && `Overpaid by ${money(res.comparison.allotment_difference ?? 0)} a month`}
                  {res.comparison.direction === "underpaid" && `Underpaid by ${money(-(res.comparison.allotment_difference ?? 0))} a month`}
                  {res.comparison.direction === "correct" && "The allotment is right, but a line is wrong"}
                  {res.comparison.direction === "unknown" && "A line is wrong"}
                </h2>
              )}
              {root && (
                <div data-testid="root">
                  <h3>First wrong line: {root.label}</h3>
                  <p>{root.explanation}</p>
                  <p>
                    Budget {money(root.worker)} · Rules {money(root.engine)} · Rule: {root.rule}
                  </p>
                </div>
              )}
              <table data-testid="lines">
                <thead>
                  <tr>
                    <th align="left">Line</th>
                    <th align="right">Caseworker</th>
                    <th align="right">Rules</th>
                    <th align="left">Rule</th>
                  </tr>
                </thead>
                <tbody>
                  {LINES.map(([k, label]) => {
                    const l = engineLines.get(k);
                    const f = res.comparison!.findings.find((x) => x.key === k);
                    return (
                      <tr key={k} style={f ? { background: f.root ? "#ffe3e3" : "#fff4e0", color: "#111" } : undefined}>
                        <td>{label}</td>
                        <td align="right" style={{ paddingRight: 12 }}>{worker[k] !== undefined && worker[k] !== "" ? money(Number(worker[k])) : "–"}</td>
                        <td align="right" style={{ paddingRight: 12 }}>{l ? money(l.value) : "–"}</td>
                        <td>{l?.rule}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <CostShare state={res.engine?.state} monthlyDifference={res.comparison.allotment_difference} />
              {res.engine?.standards_applied?.map((s) => (
                <p key={s.label}>
                  Uses the published {s.label}: {money(s.value)} (the engine still had {money(s.engine_value)}). Source: <a href={s.url}>{s.source}</a>
                </p>
              ))}
              <p data-testid="sandbox">
                Computed by {res.engine?.engine?.name} {res.engine?.engine?.version} in {res.sandbox?.provider ?? res.sandbox?.backend} sandbox {res.sandbox?.id} in{" "}
                {res.sandbox?.seconds.toFixed(1)} s{res.sandbox?.network ? `, ${res.sandbox.network}` : ""}. {res.engine?.conversion}.
              </p>
              {res.extraction?.missing?.length ? (
                <p>Also not in the note (not needed for this budget, worth confirming): {res.extraction.missing.join("; ")}</p>
              ) : null}
              <p>
                <button onClick={() => setDecision("approved")} data-testid="approve">
                  Approve
                </button>{" "}
                <button onClick={() => setDecision("sent back")} data-testid="send-back">
                  Send back to caseworker
                </button>
              </p>
              {decision && <p data-testid="decision">Supervisor decision: {decision}.</p>}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
