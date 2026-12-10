"""A random survival forest stored as plain arrays, evaluated with numpy alone (decisions D-062).

scikit-survival keeps, in every leaf of every tree, the cumulative hazard at each of the
forest's unique event times, and predicts by averaging the leaves' hazards over the trees. The
service then reads that average on the monthly grid (models/combine.step_on_grid). Reading each
leaf on the grid first and averaging afterwards gives the same numbers, so a forest can be stored
as:

- the tree structure: split feature, threshold, left and right child of every node;
- one row per leaf: its cumulative hazard on months 1..96.

That is about 50 MB for the deployed model instead of ~1.1 GB in memory, and needs no
scikit-learn at prediction time.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

FILES = ("feature", "threshold", "left", "right", "leaf", "chf", "roots")


@dataclass
class CompactForest:
    feature: np.ndarray  # (nodes,) int16: split column, -1 for a leaf
    threshold: np.ndarray  # (nodes,) float64: go left if x <= threshold
    left: np.ndarray  # (nodes,) int32: global index of the left child, -1 for a leaf
    right: np.ndarray  # (nodes,) int32
    leaf: np.ndarray  # (nodes,) int32: row of `chf` for a leaf, -1 otherwise
    chf: np.ndarray  # (leaves, months) float32: each leaf's cumulative hazard on the grid
    roots: np.ndarray  # (trees,) int32: global index of each tree's root

    @property
    def n_trees(self) -> int:
        return len(self.roots)

    @classmethod
    def from_sksurv(cls, forest, grid: np.ndarray) -> "CompactForest":
        """Copy a fitted sksurv RandomSurvivalForest (low_memory=False)."""
        times = forest.unique_times_
        idx = np.searchsorted(times, grid, side="right") - 1  # same rule as step_on_grid
        ok = idx >= 0
        parts: dict[str, list] = {k: [] for k in FILES}
        offset = leaf_offset = 0
        for est in forest.estimators_:
            t = est.tree_
            is_leaf = t.children_left == -1
            leaf_ids = np.flatnonzero(is_leaf)
            on_grid = np.zeros((len(leaf_ids), len(grid)))
            on_grid[:, ok] = t.value[leaf_ids][:, idx[ok], 0]  # slot 0 = cumulative hazard
            leaf_row = np.full(t.node_count, -1, dtype=np.int32)
            leaf_row[leaf_ids] = np.arange(len(leaf_ids)) + leaf_offset
            parts["feature"].append(np.where(is_leaf, -1, t.feature).astype(np.int16))
            parts["threshold"].append(t.threshold.astype(np.float64))
            parts["left"].append(np.where(is_leaf, -1, t.children_left + offset).astype(np.int32))
            parts["right"].append(np.where(is_leaf, -1, t.children_right + offset).astype(np.int32))
            parts["leaf"].append(leaf_row)
            parts["chf"].append(on_grid.astype(np.float32))
            parts["roots"].append(np.array([offset], dtype=np.int32))
            offset += t.node_count
            leaf_offset += len(leaf_ids)
        return cls(**{k: np.concatenate(v) for k, v in parts.items()})

    def save(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        for name in FILES:
            np.save(folder / f"{name}.npy", getattr(self, name))

    @classmethod
    def load(cls, folder: Path, mmap: bool = False) -> "CompactForest":
        mode = "r" if mmap else None
        return cls(**{k: np.load(folder / f"{k}.npy", mmap_mode=mode) for k in FILES})

    def __post_init__(self):
        # Lookup tables for the walk: child[2 * node + 1] is the right child, feature as int32.
        self._child = np.stack([np.asarray(self.left), np.asarray(self.right)], axis=1).ravel()
        self._feature = np.asarray(self.feature).astype(np.int32)
        self._threshold = np.asarray(self.threshold)
        self._leaf = np.asarray(self.leaf)

    def apply(self, X: np.ndarray) -> np.ndarray:
        """Leaf row (in `chf`) reached by each sample in each tree: (trees, samples).

        All trees and samples walk down together; finished paths drop out of the working set,
        so the work is the total path length, not trees x samples x max depth.
        """
        X = np.ascontiguousarray(X, dtype=np.float32)  # scikit-learn compares float32 inputs too
        n, ncol = X.shape
        flat = X.ravel()
        node = np.repeat(np.asarray(self.roots), n).astype(np.int32)  # tree t, sample i: t*n + i
        offset = np.tile(np.arange(n, dtype=np.int32) * ncol, self.n_trees)  # sample's row in flat
        active = np.flatnonzero(self._feature[node] >= 0).astype(np.int32)
        while active.size:
            nd = node[active]
            go_right = flat[offset[active] + self._feature[nd]] > self._threshold[nd]
            nxt = self._child[2 * nd + go_right]
            node[active] = nxt
            active = active[self._feature[nxt] >= 0]
        return self._leaf[node].reshape(self.n_trees, n)

    def cumulative_hazard(self, X: np.ndarray, months: int | None = None) -> np.ndarray:
        """Forest cumulative hazard on months 1..months: (samples, months)."""
        months = self.chf.shape[1] if months is None else months
        # Score each distinct row once (explanations repeat many rows), then spread back.
        rows, back = np.unique(np.asarray(X, dtype=np.float32), axis=0, return_inverse=True)
        leaves = self.apply(rows)
        chf = self.chf[:, :months]
        total = np.zeros((len(rows), months))
        for t in range(self.n_trees):
            total += chf[leaves[t]]
        return (total / self.n_trees)[back.ravel()]
