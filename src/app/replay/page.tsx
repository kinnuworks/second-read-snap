"use client";

import Link from "next/link";
import { useState } from "react";
import data from "@/lib/replay.json";
import { Nav } from "@/components/Nav";

type Summary = Record<string, string | number>;
type LiveCase = (typeof data.cases)[number];
type Row = { c: LiveCase; status: "running" | "caught" | "missed" | "correct" | "false alarm" | "no answer"; found?: string | null; seconds?: number; detail?: string };

const of = (s: string | number) => String(s).replace("/", " of ");
const interval = (s: string | number) => {
  const m = String(s).match(/interval ([\d.]+%) to ([\d.]+%)/);
  return m ? `95% interval ${m[1]} to ${m[2]}` : "";
};

function Recorded() {
  const last = data.runs[data.runs.length - 1].summary as Summary;
  return (
    <section className="rd-panel" data-testid="recorded">
      <div className="rd-stats">
        <div className="rd-stat">
          <span className="rd-stat__value ui-num">{of(last.ours_detection)}</span>
          <span className="rd-stat__label">Second Read: planted error found</span>
          <span className="rd-stat__note">{interval(last.ours_detection_interval)}</span>
        </div>
        <div className="rd-stat rd-stat--base">
          <span className="rd-stat__value ui-num">{of(last.base_detection)}</span>
          <span className="rd-stat__label">Model alone: planted error found</span>
          <span className="rd-stat__note">{interval(last.base_detection_interval)}</span>
        </div>
        <div className="rd-stat">
          <span className="rd-stat__value ui-num">{of(last.ours_false_alarms)}</span>
          <span className="rd-stat__label">Second Read: false alarms</span>
          <span className="rd-stat__note">{interval(last.ours_false_alarm_interval)}</span>
        </div>
        <div className="rd-stat rd-stat--base">
          <span className="rd-stat__value ui-num">{of(last.base_false_alarms)}</span>
          <span className="rd-stat__label">Model alone: false alarms</span>
          <span className="rd-stat__note">{interval(last.base_false_alarm_interval)}</span>
        </div>
      </div>
      <h2>Recorded results</h2>
      <p>
        Back-test on seeded synthetic cases. Each slice has 150 budgets with one planted error of a common FNS error type and 50
        correct budgets. Second Read reads the case note, computes the budget with the rules engine in a sandbox and names the first
        wrong line. The baseline is the same AI model reading the same note and budget on its own. No real users or real case files.
      </p>
      <div className="rd-lines-wrap">
      <table className="rd-table">
        <thead>
          <tr>
            <th>Run</th>
            <th>Second Read: planted error found</th>
            <th>Model alone: planted error found</th>
            <th>Second Read: false alarms</th>
            <th>Model alone: false alarms</th>
          </tr>
        </thead>
        <tbody>
          {data.runs.map((r) => {
            const s = r.summary as Summary;
            return (
              <tr key={r.id}>
                <td>
                  {r.title}
                  <br />
                  <small>
                    {r.note} Commit {r.commit}.
                  </small>
                </td>
                <td>
                  {of(s.ours_detection)}
                  <br />
                  <small>{interval(s.ours_detection_interval)}</small>
                </td>
                <td>
                  {of(s.base_detection)}
                  <br />
                  <small>{interval(s.base_detection_interval)}</small>
                </td>
                <td>
                  {of(s.ours_false_alarms)}
                  <br />
                  <small>{interval(s.ours_false_alarm_interval)}</small>
                </td>
                <td>
                  {of(s.base_false_alarms)}
                  <br />
                  <small>{interval(s.base_false_alarm_interval)}</small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="rd-small">
        Rerun: <code>node --env-file=.env.local evidence/run_eval.mjs evidence/cases-test2.json evidence/results-test2</code>
      </p>
    </section>
  );
}

export default function Replay() {
  const [count, setCount] = useState(6);
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);

  async function run() {
    const picked = [...data.cases].sort(() => Math.random() - 0.5).slice(0, count);
    const state: Row[] = picked.map((c) => ({ c, status: "running" }));
    setRows([...state]);
    setRunning(true);
    let next = 0;
    async function worker() {
      while (next < picked.length) {
        const i = next++;
        const c = picked[i];
        try {
          const r = await fetch("/api/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: c.note, worker: c.worker }) });
          const j = await r.json();
          if (j.status !== "checked") {
            state[i] = { c, status: "no answer", detail: j.error ?? `missing: ${(j.missing ?? []).join(", ")}` };
          } else {
            const root = j.comparison.findings.find((f: { root: boolean }) => f.root);
            const found: string | null = root?.key ?? null;
            const status = c.error ? (found === c.error.line ? "caught" : "missed") : found ? "false alarm" : "correct";
            state[i] = { c, status, found, seconds: j.seconds };
          }
        } catch (e) {
          state[i] = { c, status: "no answer", detail: String(e) };
        }
        setRows([...state]);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    setRunning(false);
  }

  const done = rows.filter((r) => r.status !== "running");
  const errors = done.filter((r) => r.c.error);
  const caught = done.filter((r) => r.status === "caught").length;
  const alarms = done.filter((r) => r.status === "false alarm").length;

  return (
    <div className="rd">
    <Nav here="replay" />
    <main className="rd-replay ui-page">
      <p className="rd-small">
        <Link href="/">Second Read</Link> / QC replay
      </p>
      <h1>Does it catch the errors that cost states money?</h1>
      <Recorded />
      <section className="rd-panel">
        <h2>Replay held-out cases live</h2>
        <p>
          Picks cases at random from the second held-out slice and runs each one through the same path as the main screen: the model
          reads the note, the rules engine runs in a sandbox, and the comparison names the first wrong line.
        </p>
        <div className="rd-controls">
        <label className="rd-field">
          <span className="rd-field__label">Cases</span>
          <select className="rd-select" value={count} onChange={(e) => setCount(Number(e.target.value))} data-testid="replay-count" disabled={running}>
            {[6, 12, 24].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button className="ui-btn" onClick={run} disabled={running} data-testid="replay-run">
          {running ? "Replaying…" : "Replay"}
        </button>
        </div>
        {rows.length > 0 && (
          <p className="rd-tally" data-testid={running ? "replay-progress" : "replay-done"}>
            {done.length} of {rows.length} checked. Planted errors found: {caught} of {errors.length}. False alarms on correct budgets:{" "}
            {alarms} of {done.length - errors.length}.
          </p>
        )}
        {rows.length > 0 && (
          <div className="rd-lines-wrap">
          <table className="rd-table">
            <tbody data-testid="replay-rows">
              <tr>
                <th>Seed</th>
                <th>Household</th>
                <th>Planted error</th>
                <th>Second Read found</th>
                <th>Result</th>
                <th className="rd-n">Seconds</th>
              </tr>
              {rows.map((r) => (
                <tr key={r.c.seed} className={r.status === "caught" ? "rd-row--caught" : r.status === "missed" ? "rd-row--missed" : r.status === "false alarm" ? "rd-row--alarm" : undefined}>
                  <td>{r.c.seed}</td>
                  <td>
                    {r.c.size} people, {r.c.state}
                  </td>
                  <td>{r.c.error ? `${r.c.error.type} (${r.c.error.line})` : "none: correct budget"}</td>
                  <td>{r.status === "running" ? "…" : (r.found ?? "no wrong line")}</td>
                  <td title={r.detail}>{r.status}</td>
                  <td className="rd-n ui-num">{r.seconds?.toFixed(1) ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </main>
    </div>
  );
}
