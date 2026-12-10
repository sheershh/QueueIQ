"""Load test a deployed QueueIQ API and write reports/load_test.md (decisions D-063).

    python scripts/load_test.py https://<deployment>      (or `make load-test URL=...`)

Three scenarios, run one after another from this machine:
1. Repeat traffic: many users asking about the same popular projects. After one warm-up call per
   project, the CDN should answer everything without running the model.
2. New predictions: every request is a project nobody asked before, so each one runs the model
   (cache MISS). A per-run label in `name` guarantees that, without changing the inputs.
3. New explanations: the same for the slow endpoint (exact Shapley values).

Every number in the report comes from this run. Latency is measured at the client, so it includes
the network between this machine and Vercel; `Server-Timing` gives the time spent in the app.
"""

import argparse
import asyncio
import json
import platform
import random
import statistics
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

REPORT = Path(__file__).resolve().parents[1] / "reports" / "load_test.md"


def pct(values: list[float], q: float) -> float:
    s = sorted(values)
    return s[min(len(s) - 1, round(q * (len(s) - 1)))] if s else float("nan")


def server_ms(r: httpx.Response) -> float | None:
    t = r.headers.get("server-timing", "")
    return float(t.split("dur=")[1]) if "dur=" in t else None


async def run(client: httpx.AsyncClient, paths: list[str], concurrency: int) -> dict:
    """Send every path, at most `concurrency` at a time; collect what each response says."""
    gate = asyncio.Semaphore(concurrency)
    rows = []

    async def one(path: str):
        async with gate:
            t = time.perf_counter()
            try:
                r = await client.get(path)
                rows.append(
                    {
                        "ms": 1000 * (time.perf_counter() - t),
                        "status": r.status_code,
                        "cache": r.headers.get("x-vercel-cache", "-"),
                        "server_ms": server_ms(r),
                        "instance": r.headers.get("x-queueiq-instance"),
                    }
                )
            except httpx.HTTPError as e:
                rows.append({"ms": 1000 * (time.perf_counter() - t), "status": type(e).__name__})

    start = time.perf_counter()
    await asyncio.gather(*(one(p) for p in paths))
    wall = time.perf_counter() - start
    ok = [r for r in rows if r["status"] == 200]
    misses = [r for r in ok if r["cache"] != "HIT"]
    server = [r["server_ms"] for r in misses if r["server_ms"] is not None]
    statuses: dict[str, int] = {}
    for r in rows:
        statuses[str(r["status"])] = statuses.get(str(r["status"]), 0) + 1
    return {
        "requests": len(rows),
        "concurrency": concurrency,
        "seconds": wall,
        "per_second": len(rows) / wall,
        "statuses": statuses,
        "ok_share": len(ok) / len(rows),
        "hit_share": sum(r["cache"] == "HIT" for r in ok) / max(len(ok), 1),
        "p50": pct([r["ms"] for r in ok], 0.5),
        "p95": pct([r["ms"] for r in ok], 0.95),
        "p99": pct([r["ms"] for r in ok], 0.99),
        "server_p50": statistics.median(server) if server else None,
        "instances": len({r["instance"] for r in misses if r.get("instance")}),
    }


def projects(options: dict, n: int, rng: random.Random, label: str) -> list[str]:
    pairs = [(iso, s) for iso, states in options["states"].items() for s in states]
    out = []
    for i in range(n):
        iso, state = rng.choice(pairs)
        q = httpx.QueryParams(
            {
                "name": f"{label}{i}",
                "iso": iso,
                "state": state,
                "fuel": rng.choice(options["fuels"]),
                "capacity_mw": round(10 ** rng.uniform(0, 3), 1),
                "storage": rng.choice(["true", "false"]),
            }
        )
        out.append(str(q))
    return out


def fmt(x, unit="", digits=0) -> str:
    return "-" if x is None else f"{x:,.{digits}f}{unit}"


async def main(url: str, repeat: int, new_predict: int, new_explain: int) -> None:
    rng = random.Random()
    label = f"lt{rng.randrange(16**6):06x}-"  # this run's label: its requests are never cached yet
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=100)
    async with httpx.AsyncClient(base_url=url, timeout=60, limits=limits) as client:
        health = (await client.get("/api/v1/health")).json()
        options = (await client.get("/api/v1/options")).json()

        popular = [f"/api/v1/predict?{q}" for q in projects(options, 20, rng, label + "pop")]
        await run(client, popular, 20)  # warm-up: one call each fills the cache
        results = {
            "Repeat traffic (20 popular projects)": await run(
                client, [rng.choice(popular) for _ in range(repeat)], 64
            ),
            "New predictions (every request unique)": await run(
                client,
                [f"/api/v1/predict?{q}" for q in projects(options, new_predict, rng, label)],
                32,
            ),
            "New explanations (every request unique)": await run(
                client,
                [f"/api/v1/explain?{q}" for q in projects(options, new_explain, rng, label + "x")],
                16,
            ),
        }

    lines = [
        "# Load test of the hosted API",
        "",
        f"Generated by `scripts/load_test.py` on {datetime.now(UTC):%Y-%m-%d %H:%M} UTC against "
        f"{url} (build `{health.get('build')}`, Vercel Hobby plan: free, 1 vCPU / 2 GB per "
        "instance, function region iad1).",
        f"Client: one laptop on a home connection ({platform.system()}), so latency includes "
        "that network. *Server time* is the median time spent inside the app on requests that "
        "ran it (cache MISS), from the `Server-Timing` header.",
        "",
        "| Scenario | Requests | Concurrency | Throughput | OK | Served by CDN | p50 / p95 / p99 "
        "latency | Server time | Instances seen |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for name, r in results.items():
        lines.append(
            f"| {name} | {r['requests']:,} | {r['concurrency']} | "
            f"{fmt(r['per_second'], ' req/s', 1)}"
            f" | {100 * r['ok_share']:.1f}% | {100 * r['hit_share']:.1f}% | "
            f"{fmt(r['p50'])} / {fmt(r['p95'])} / {fmt(r['p99'])} ms | "
            f"{fmt(r['server_p50'], ' ms', 1)} | {r['instances'] or '-'} |"
        )
    lines += [
        "",
        "Status codes: "
        + "; ".join(f"{n}: {json.dumps(r['statuses'])}" for n, r in results.items()),
        "",
        "Throughput here is limited by one client machine and its connection; it is a lower bound "
        "on what the deployment can serve, not its ceiling.",
        "",
    ]
    REPORT.write_text("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("--repeat", type=int, default=3000)
    ap.add_argument("--new-predict", type=int, default=600)
    ap.add_argument("--new-explain", type=int, default=60)
    a = ap.parse_args()
    asyncio.run(main(a.url.rstrip("/"), a.repeat, a.new_predict, a.new_explain))
