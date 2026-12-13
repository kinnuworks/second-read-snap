"use client";

import replay from "@/lib/replay.json";
import { useEffect, useMemo, useRef, useState } from "react";
import samples from "@/lib/samples.json";
import type { EngineResult, Finding } from "@/lib/types";
import { CostShare } from "@/components/CostShare";
import { Nav } from "@/components/Nav";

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
  const [replayKey, setReplayKey] = useState(0);
  const resultRef = useRef<HTMLDivElement>(null);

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
    const state = q.get("state");
    // Reads ?sample= and ?state= once on load; the URL isn't known during server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (s) load(s);
    // ?state= shows one screen for design checks. Loading and error are previews: no request is sent.
    if (state === "loading") return setBusy(true);
    if (state === "error") return setRes({ error: "This is a preview of the error screen. No request was sent." });
    if (state === "empty") return;
    // A plain visit runs the first sample at once, so the first screen shows a real result, not an empty form.
    const plain = [...q.keys()].every((k) => ["direction", "record", "motion", "webgl", "lite"].includes(k));
    if (q.get("run") === "1" || state === "result" || plain) setTimeout(() => document.getElementById("run")?.click(), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The signature moment: the verdict lands, then the red box closes around the first wrong line. R replays it.
  useEffect(() => {
    const d = (window as unknown as { design?: { onReplay?: (fn: () => void) => void } }).design;
    d?.onReplay?.(() => setReplayKey((k) => k + 1));
  }, []);
  useEffect(() => {
    const el = resultRef.current;
    if (!el || res?.status !== "checked") return;
    el.querySelectorAll("[data-reveal]").forEach((n) => n.setAttribute("data-reveal", ""));
    const t = requestAnimationFrame(() => el.querySelectorAll("[data-reveal]").forEach((n) => n.setAttribute("data-reveal", "in")));
    return () => cancelAnimationFrame(t);
  }, [res, replayKey]);

  const engineLines = useMemo(() => new Map((res?.engine?.lines ?? []).map((l) => [l.key, l])), [res]);
  const root = res?.comparison?.findings.find((f) => f.root);
  const sample = list.find((x) => x.id === sampleId);
  const status = busy
    ? { cls: "ui-pill--live", text: "Running" }
    : res?.error
      ? { cls: "ui-pill--bad", text: "Not run" }
      : res?.status === "missing_facts"
        ? { cls: "ui-pill--warn", text: "Needs a fact" }
        : res?.status === "checked"
          ? root
            ? { cls: "ui-pill--bad", text: "Send back" }
            : { cls: "ui-pill--ok", text: "Matches" }
          : { cls: "", text: "Ready" };

  return (
    <div className="rd">
      <Nav />
      <main>
        <section className="rd-hero ui-page">
          <div className="rd-hero__copy">
            <h1>
              Every SNAP budget, rechecked by the rules before it&apos;s approved<span className="rd-stop">.</span>
            </h1>
            <p className="rd-hero__deck" data-testid="headline">
              On the latest held-out test it found {headline.summary.ours_detection.replace("/", " of ")} planted budget errors with{" "}
              {headline.summary.ours_false_alarms.split("/")[0]} false alarms in {headline.summary.clean_cases} correct budgets; the same AI model reviewing
              on its own found {headline.summary.base_detection.replace("/", " of ")} and raised {headline.summary.base_false_alarms.split("/")[0]} false
              alarms. Back-test on seeded synthetic cases, not real users.
            </p>
            <p className="rd-hero__why">
              An AI model only reads the case note. The budget is computed by PolicyEngine-US, an open-source rules engine, inside a sandbox.
            </p>
          </div>
        </section>

        <section className="rd-stage ui-page" id="check">
          <figure className="rd-window">
            <div className="rd-window__bar">
              <span className="rd-window__dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="rd-window__title">
                <span className="rd-crumb">Second Read</span>
                <span className="rd-crumb-sep" aria-hidden="true">/</span>
                <span className="rd-crumb rd-crumb--now">{sample?.title ?? "Your case"}</span>
              </span>
              <span className={`ui-pill ${status.cls}`}>{status.text}</span>
            </div>

            <div className="rd-work">
              <div className="rd-inputs">
                <label className="rd-field">
                  <span className="rd-field__label">Sample case</span>
                  <select className="rd-select" value={sampleId} onChange={(e) => load(e.target.value)} data-testid="sample">
                    {list.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
                <h2 className="rd-h">Case note</h2>
                <textarea className="rd-note" aria-label="Case note" value={note} onChange={(e) => setNote(e.target.value)} rows={10} data-testid="note" />
                <div className="rd-stubs" data-testid="stubs">
                  <label className="rd-file">
                    <span className="rd-field__label">Pay stub photos (optional, up to 4)</span>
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
                    <p className="rd-small">
                      {stubs.length} pay stub{stubs.length > 1 ? "s" : ""} attached: {stubs.map((s) => s.name).join(", ")}
                    </p>
                  )}
                  {stubs.map((s) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={s.name} className="rd-stub" src={`data:${s.media_type};base64,${s.data}`} alt={`Pay stub ${s.name}`} />
                  ))}
                </div>
                <h2 className="rd-h">Caseworker&apos;s budget</h2>
                <table className="rd-budget">
                  <tbody>
                    {LINES.map(([k, label]) => (
                      <tr key={k}>
                        <td>
                          <label htmlFor={`w-${k}`}>{label}</label>
                        </td>
                        <td>
                          <input
                            id={`w-${k}`}
                            className="rd-num-input"
                            value={worker[k] ?? ""}
                            onChange={(e) => setWorker({ ...worker, [k]: e.target.value })}
                            inputMode="decimal"
                            data-testid={`w-${k}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button id="run" className="ui-btn rd-run" onClick={run} disabled={busy || !note.trim()} data-testid="run">
                  {busy ? "Running the rules in a sandbox…" : "Run second read"}
                </button>
              </div>

              <div className="rd-result" data-testid="result" ref={resultRef}>
                {!res && !busy && (
                  <div className="rd-state">
                    <h2 className="rd-state__title">Second read</h2>
                    <p>Pick a sample case or paste a case note and the caseworker&apos;s budget, then run the second read.</p>
                  </div>
                )}
                {busy && (
                  <div className="rd-state rd-state--loading" aria-live="polite">
                    <h2 className="rd-state__title">Reading the note, then running the rules in the sandbox…</h2>
                    <ol className="rd-steps">
                      <li>An AI model reads the case note and pulls out the facts</li>
                      <li>The rules engine computes the budget in a sandbox</li>
                      <li>Each line is lined up against the caseworker&apos;s</li>
                    </ol>
                    <p className="rd-small">
                      Reading the case note, then running the federal and state SNAP rules in a sandbox. The first run can take a minute while the
                      sandbox starts.
                    </p>
                  </div>
                )}
                {res?.error && (
                  <div className="rd-state rd-state--error" role="alert" data-testid="error">
                    <h2 className="rd-state__title">The check could not run</h2>
                    <p>{res.error}</p>
                    <p>Nothing was approved. Try again, or check this budget by hand.</p>
                  </div>
                )}
                {res?.status === "missing_facts" && (
                  <div className="rd-state rd-state--missing" data-testid="missing">
                    <h2 className="rd-state__title">Not enough facts to check this budget</h2>
                    <p>Second Read won&apos;t guess. Ask the caseworker for:</p>
                    <ul className="rd-missing">
                      {res.missing?.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {res?.status === "checked" && res.comparison && (
                  <div className="rd-verdict-col">
                    {res.comparison.direction === "correct" && res.comparison.findings.length === 0 ? (
                      <h2 className="rd-verdict rd-verdict--ok" data-testid="verdict" data-reveal="" style={{ ["--i" as string]: 0 }}>
                        The budget matches the rules.
                      </h2>
                    ) : (
                      <h2 className="rd-verdict" data-testid="verdict" data-reveal="" style={{ ["--i" as string]: 0 }}>
                        {res.comparison.direction === "overpaid" && `Overpaid by ${money(res.comparison.allotment_difference ?? 0)} a month`}
                        {res.comparison.direction === "underpaid" && `Underpaid by ${money(-(res.comparison.allotment_difference ?? 0))} a month`}
                        {res.comparison.direction === "correct" && "The allotment is right, but a line is wrong"}
                        {res.comparison.direction === "unknown" && "A line is wrong"}
                      </h2>
                    )}
                    {root && (
                      <div className="rd-root" data-testid="root" data-reveal="" style={{ ["--i" as string]: 1 }}>
                        <h3>First wrong line: {root.label}</h3>
                        <p>{root.explanation}</p>
                        <dl className="rd-root__nums">
                          <div>
                            <dt>Budget</dt>
                            <dd className="ui-num">{money(root.worker)}</dd>
                          </div>
                          <div>
                            <dt>Rules</dt>
                            <dd className="ui-num">{money(root.engine)}</dd>
                          </div>
                          <div className="rd-root__rule">
                            <dt>Rule</dt>
                            <dd>{root.rule}</dd>
                          </div>
                        </dl>
                      </div>
                    )}
                    <div className="rd-decide" data-reveal="" style={{ ["--i" as string]: 2 }}>
                      <button className="ui-btn ui-btn--ghost" onClick={() => setDecision("approved")} data-testid="approve">
                        Approve
                      </button>
                      <button className="ui-btn rd-sendback" onClick={() => setDecision("sent back")} data-testid="send-back">
                        Send back to caseworker
                      </button>
                      {decision && (
                        <p className="rd-decision" data-testid="decision">
                          Supervisor decision: {decision}.
                        </p>
                      )}
                    </div>
                    <div className="rd-lines-wrap">
                      <table className="rd-lines" data-testid="lines">
                        <thead>
                          <tr>
                            <th scope="col">Line</th>
                            <th scope="col" className="rd-n">
                              Caseworker
                            </th>
                            <th scope="col" className="rd-n">
                              Rules
                            </th>
                            <th scope="col">Rule</th>
                          </tr>
                        </thead>
                        <tbody>
                          {LINES.map(([k, label]) => {
                            const l = engineLines.get(k);
                            const f = res.comparison!.findings.find((x) => x.key === k);
                            return (
                              <tr key={f?.root ? `${k}-${replayKey}` : k} className={f ? (f.root ? "is-root" : "is-follow") : undefined}>
                                <td className="rd-line-label">{label}</td>
                                <td className="rd-n ui-num">{worker[k] !== undefined && worker[k] !== "" ? money(Number(worker[k])) : "–"}</td>
                                <td className="rd-n ui-num">{l ? money(l.value) : "–"}</td>
                                <td className="rd-rule">{l?.rule}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {root && (
                        <p className="rd-key">
                          <span className="rd-key__root" aria-hidden="true" /> First wrong line
                          <span className="rd-key__follow" aria-hidden="true" /> Lines that change because of it
                        </p>
                      )}
                    </div>
                    <CostShare state={res.engine?.state} monthlyDifference={res.comparison.allotment_difference} />
                    <div className="rd-meta">
                      {res.engine?.standards_applied?.map((s) => (
                        <p key={s.label}>
                          Uses the published {s.label}: {money(s.value)} (the engine still had {money(s.engine_value)}). Source: <a href={s.url}>{s.source}</a>
                        </p>
                      ))}
                      <p data-testid="sandbox">
                        Computed by {res.engine?.engine?.name} {res.engine?.engine?.version} in {res.sandbox?.provider ?? res.sandbox?.backend} sandbox{" "}
                        {res.sandbox?.id} in {res.sandbox?.seconds.toFixed(1)} s{res.sandbox?.network ? `, ${res.sandbox.network}` : ""}.{" "}
                        {res.engine?.conversion}.
                      </p>
                      {res.extraction?.missing?.length ? (
                        <p>Also not in the note (not needed for this budget, worth confirming): {res.extraction.missing.join("; ")}</p>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </figure>
        </section>
      </main>
      <footer className="rd-foot ui-page">
        <p>
          Second Read is not an eligibility decision: the supervisor decides. Sample cases are synthetic. Cost-share figures: 7 U.S.C. 2013(a)(2) and
          CBPP, 23 Jul 2026.
        </p>
      </footer>
    </div>
  );
}
