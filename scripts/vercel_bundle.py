"""Assemble the Vercel deployment: the website and the lean API as two services of one project
(`make vercel-bundle`, decisions D-063, D-064).

build/vercel/ receives:
- deploy/vercel/vercel.json and .vercelignore: the services and the public routes
  (/api/* to the API, everything else to the website);
- api/: deploy/vercel/api/* (entry point, pinned requirements, Python version), exactly the
  queueiq modules the API imports (found by importing it in a fresh process, with a check that
  nothing heavy such as pandas or scikit-learn comes with them), and the engine files from
  build/engine/ (`make engine`) plus a BUILD stamp served by /health;
- web/: the Next.js site's sources and its generated data (`make site-data`), without
  node_modules or build output (Vercel installs and builds it).
The Vercel project link (build/vercel/.vercel/) is kept between builds. Deploy: `make deploy`.
"""

import json
import shutil
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
DEPLOY = ROOT / "deploy" / "vercel"
ENGINE = ROOT / "build" / "engine"
WEB = ROOT / "web"
OUT = ROOT / "build" / "vercel"
WEB_SKIP = (  # local-only files; .gitignore too, so the generated data in it is still uploaded
    ".gitignore",
    "node_modules",
    ".next",
    ".vercel",
    "test-results",
    "shots",
    "next-env.d.ts",
    "*.tsbuildinfo",
    ".env*",
)
HEAVY = ("pandas", "sklearn", "sksurv", "scipy", "lightgbm", "streamlit", "mlflow", "pyarrow")

PROBE = """
import json, sys
import queueiq.engine.api
files = sorted(m.__file__ for n, m in sys.modules.items()
               if n.split(".")[0] == "queueiq" and getattr(m, "__file__", None))
heavy = sorted({n.split(".")[0] for n in sys.modules} & set(sys.argv[1:]))
print(json.dumps({"files": files, "heavy": heavy}))
"""


def api_modules() -> list[Path]:
    out = subprocess.run(
        [sys.executable, "-c", PROBE, *HEAVY], capture_output=True, text=True, check=True
    )
    found = json.loads(out.stdout.strip().splitlines()[-1])
    if found["heavy"]:
        raise SystemExit(f"The API imports heavy packages: {found['heavy']}")
    return [Path(f) for f in found["files"]]


def build_stamp() -> str:
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True).stdout

    sha = git("rev-parse", "--short", "HEAD").strip() or "unknown"
    dirty = "+changes" if git("status", "--porcelain", "--", "src", "deploy", "web").strip() else ""
    return f"{sha}{dirty} {datetime.now(UTC):%Y-%m-%dT%H:%MZ}"


def main() -> None:
    if not (ENGINE / "spec.json").exists():
        raise SystemExit("build/engine/ is missing: run `make engine` first.")
    if not (WEB / "src" / "data" / "site.json").exists():
        raise SystemExit("web/src/data/site.json is missing: run `make site-data` first.")
    OUT.mkdir(parents=True, exist_ok=True)
    for item in OUT.iterdir():  # keep the project link, replace everything else
        if item.name != ".vercel":
            shutil.rmtree(item) if item.is_dir() else item.unlink()
    for name in ("vercel.json", ".vercelignore"):
        shutil.copy2(DEPLOY / name, OUT / name)

    api = OUT / "api"
    shutil.copytree(DEPLOY / "api", api)
    modules = api_modules()
    for f in modules:
        dest = api / f.relative_to(SRC)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dest)
    shutil.copytree(ENGINE, api / "engine")
    (api / "engine" / "BUILD").write_text(build_stamp() + "\n")

    shutil.copytree(WEB, OUT / "web", ignore=shutil.ignore_patterns(*WEB_SKIP))

    def size(folder: Path) -> float:
        return sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()) / 1e6

    print(
        f"Wrote {OUT}: api {len(modules)} modules, {size(api):.1f} MB before dependencies; "
        f"web {size(OUT / 'web'):.1f} MB before install"
    )


if __name__ == "__main__":
    main()
