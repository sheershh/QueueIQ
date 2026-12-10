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

    def coalition_hazard(
        self,
        x: np.ndarray,
        background: np.ndarray,
        column_group: np.ndarray,
        n_groups: int,
        months: int,
    ) -> np.ndarray:
        """Average cumulative hazard of every mixed row used by grouped Shapley values.

        For coalition S (bit g set = group g taken from `x`) and background row b, the mixed row
        has x's columns for the groups in S and b's elsewhere. Returns (2^n_groups, len(b), months),
        the same numbers as `cumulative_hazard` on all those rows (tests check), with far less
        work: each tree is walked once per background row, and the walk forks only at a split
        where x and b go different ways, sending the coalitions that contain the split's group
        after x and the rest after b. A bit mask carries which coalitions took each path.
        """
        if n_groups > 7:
            raise ValueError("coalition masks hold at most 7 groups (128 coalitions)")
        n_coal, nb = 1 << n_groups, len(background)
        x = np.asarray(x, dtype=np.float32)
        bflat = np.ascontiguousarray(background, dtype=np.float32).ravel()
        ncol = len(x)
        # Coalitions as two 64-bit words: bit S of (lo, hi) for S < 64, S >= 64.
        coal = np.arange(128)
        inside = (coal[None, :] >> np.arange(n_groups)[:, None]) & 1  # (groups, 128)
        words = np.packbits(inside.astype(np.uint8), axis=1, bitorder="little").view("<u8")
        g_lo, g_hi = words[:, 0].copy(), words[:, 1].copy()
        all_bits = np.packbits((coal < n_coal).astype(np.uint8), bitorder="little").view("<u8")

        start = np.repeat(np.asarray(self.roots), nb).astype(np.int32)
        node = start
        brow = np.tile(np.arange(nb, dtype=np.int32), self.n_trees)
        lo = np.full(len(node), all_bits[0], dtype=np.uint64)
        hi = np.full(len(node), all_bits[1], dtype=np.uint64)
        done = []
        while node.size:
            feat = self._feature[node]
            leaf = feat < 0
            if leaf.any():
                done.append((brow[leaf], node[leaf], lo[leaf], hi[leaf]))
                keep = ~leaf
                node, brow, lo, hi, feat = node[keep], brow[keep], lo[keep], hi[keep], feat[keep]
                if not node.size:
                    break
            thr = self._threshold[node]
            to_x = x[feat] > thr
            to_b = bflat[brow * ncol + feat] > thr
            fork = np.flatnonzero(to_x != to_b)
            # Coalitions holding the split's group follow x; the others fork off after b.
            g = column_group[feat[fork]]
            out_lo, out_hi = lo[fork] & ~g_lo[g], hi[fork] & ~g_hi[g]
            lo[fork] &= g_lo[g]
            hi[fork] &= g_hi[g]
            fork_node = self._child[2 * node[fork] + to_b[fork]]
            node = self._child[2 * node + to_x]
            node = np.concatenate([node, fork_node])
            brow = np.concatenate([brow, brow[fork]])
            lo, hi = np.concatenate([lo, out_lo]), np.concatenate([hi, out_hi])
            live = (lo | hi) != 0
            if not live.all():
                node, brow, lo, hi = node[live], brow[live], lo[live], hi[live]

        brow, node, lo, hi = (np.concatenate(a) for a in zip(*done, strict=True))
        rows = self._leaf[node]
        bits = np.unpackbits(
            np.stack([lo, hi], axis=1).astype("<u8").view(np.uint8), axis=1, bitorder="little"
        )[:, :n_coal]
        # Sum each background row's leaf hazards into every coalition that reached the leaf.
        order = np.argsort(brow, kind="stable")
        bounds = np.searchsorted(brow[order], np.arange(nb + 1))
        out = np.empty((n_coal, nb, months))
        for j in range(nb):
            sel = order[bounds[j] : bounds[j + 1]]
            out[:, j] = bits[sel].T.astype(np.float64) @ self.chf[rows[sel], :months].astype(
                np.float64
            )
        return out / self.n_trees
