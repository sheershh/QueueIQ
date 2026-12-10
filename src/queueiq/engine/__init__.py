"""Lean prediction engine: the deployed model as arrays, served by numpy alone (D-062)."""

from queueiq import config

OUT_DIR = config.PROJECT_ROOT / "build" / "engine"  # written by engine/export.py (`make engine`)
