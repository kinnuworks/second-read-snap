import data from "@/lib/costshare.json";

type Row = { state: string; error_rate_fy2025: number; share_pct: number; delayed: boolean; cost_shift_musd: number };
const states = data.states as Record<string, Row>;

const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** What this state's payment error rate will cost it from FY2028, and what this one budget was off by. */
export function CostShare({ state, monthlyDifference }: { state?: string; monthlyDifference: number | null }) {
  const r = state ? states[state.toUpperCase()] : undefined;
  if (!r) return null;
  const off = monthlyDifference ? Math.abs(monthlyDifference) : 0;
  return (
    <section className="rd-cost" id="cost" data-testid="cost-share">
      <h3>What error costs {r.state}</h3>
      <p className="rd-cost__rate">
        <span className="ui-num">{r.error_rate_fy2025.toFixed(2)}%</span> FY2025 payment error rate
      </p>
      <p>
        {r.state}&apos;s FY2025 SNAP payment error rate was {r.error_rate_fy2025.toFixed(2)}%.{" "}
        {r.delayed
          ? "That is high enough to qualify for a one-year delay of the new cost share, after which the state pays a share set by its error rate."
          : r.share_pct === 0
            ? "At that rate the state pays none of its SNAP benefit costs from FY2028."
            : `At that rate, from FY2028 the state pays ${r.share_pct}% of its SNAP benefit costs, about $${r.cost_shift_musd.toLocaleString("en-US")} million a year (CBPP estimate).`}
      </p>
      {off > 0 && (
        <p>
          This one budget was off by {dollars(off)} a month, {dollars(off * 12)} a year. Errors like it are what the payment
          error rate counts.
        </p>
      )}
      <p className="rd-small">
        Tiers: under 6% pays nothing; 6% to under 8% pays 5%; 8% to under 10% pays 10%; 10% or more pays 15% (7 U.S.C.
        2013(a)(2), as amended by P.L. 119-21). Rates and estimates: <a href={data.url}>CBPP, 23 Jul 2026, Table 1</a>.
      </p>
    </section>
  );
}
