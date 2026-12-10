"""Assemble the Vercel deployment of the lean API (`make vercel-bundle`, decisions D-063).

build/vercel/ receives:
- deploy/vercel/* (entry point, pinned requirements, Python version, vercel.json);
- exactly the queueiq modules the API imports, found by importing it in a fresh process, and a
  check that nothing heavy (pandas, scikit-learn, ...) comes with them;
- the engine files from build/engine/ (`make engine`) plus a BUILD stamp served by /health.
The Vercel project link (build/vercel/.vercel/) is kept between builds. Deploy: `make deploy-api`.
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
OUT = ROOT / "build" / "vercel"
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
    dirty = "+changes" if git("status", "--porcelain", "--", "src", "deploy").strip() else ""
    return f"{sha}{dirty} {datetime.now(UTC):%Y-%m-%dT%H:%MZ}"


def main() -> None:
    if not (ENGINE / "spec.json").exists():
        raise SystemExit("build/engine/ is missing: run `make engine` first.")
    OUT.mkdir(parents=True, exist_ok=True)
    for item in OUT.iterdir():  # keep the project link, replace everything else
        if item.name != ".vercel":
            shutil.rmtree(item) if item.is_dir() else item.unlink()
    for f in DEPLOY.iterdir():
        shutil.copy2(f, OUT / f.name)
    modules = api_modules()
    for f in modules:
        dest = OUT / f.relative_to(SRC)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dest)
    shutil.copytree(ENGINE, OUT / "engine")
    (OUT / "engine" / "BUILD").write_text(build_stamp() + "\n")
    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file() and ".vercel" not in f.parts)
    print(f"Wrote {OUT}: {len(modules)} modules, {size / 1e6:.1f} MB before dependencies")


if __name__ == "__main__":
    main()
