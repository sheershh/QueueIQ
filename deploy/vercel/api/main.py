"""Vercel entry point: the lean engine behind FastAPI (decisions D-063).

Assembled into build/vercel/api/ by `make vercel-bundle`, next to the engine files in engine/.
"""

from pathlib import Path

from queueiq.engine.api import create_app

app = create_app(Path(__file__).resolve().parent / "engine")
