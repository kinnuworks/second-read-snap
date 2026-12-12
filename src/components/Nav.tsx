import Link from "next/link";

/** The header on both screens: the name, then the two places a judge goes. */
export function Nav({ here }: { here?: "check" | "replay" }) {
  return (
    <header className="rd-nav">
      <div className="rd-nav__inner ui-page">
        <Link className="rd-brand" href="/">
          Second Read<span className="rd-stop">.</span>
        </Link>
        <nav className="rd-nav__links" aria-label="Main">
          <Link href="/#check" aria-current={here === "check" ? "page" : undefined}>
            Case check
          </Link>
          <Link href="/replay" aria-current={here === "replay" ? "page" : undefined}>
            Test results
          </Link>
        </nav>
      </div>
    </header>
  );
}
