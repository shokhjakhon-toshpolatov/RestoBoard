"""Case-insensitive prefix tree mapping names to ids (menu search).

Complexity (L = length of the name / prefix, m = number of matches, K = nodes under the prefix):
    insert  O(L)
    remove  O(L)
    prefix  O(L + K)   -> finds the prefix node in O(L), then walks its subtree
Search cost is independent of the total number of names, unlike a linear
``name.startswith(p)`` scan which is O(N * L).
"""
from __future__ import annotations

from typing import Any


class _TrieNode:
    __slots__ = ("children", "ids")

    def __init__(self) -> None:
        self.children: dict[str, _TrieNode] = {}
        self.ids: list[Any] = []   # ids of names that END at this node


class Trie:
    def __init__(self) -> None:
        self._root = _TrieNode()
        self._count = 0

    def __len__(self) -> int:
        return self._count

    @staticmethod
    def _norm(s: str) -> str:
        return s.casefold()

    def insert(self, name: str, id: Any) -> None:
        """Associate id with name. O(L). Duplicate (name, id) pairs are ignored."""
        node = self._root
        for ch in self._norm(name):
            nxt = node.children.get(ch)
            if nxt is None:
                nxt = node.children[ch] = _TrieNode()
            node = nxt
        if id not in node.ids:
            node.ids.append(id)
            self._count += 1

    def remove(self, name: str, id: Any) -> bool:
        """Remove (name, id) and prune empty branches. O(L). False if absent."""
        key = self._norm(name)
        path: list[tuple[_TrieNode, str]] = []
        node = self._root
        for ch in key:
            nxt = node.children.get(ch)
            if nxt is None:
                return False
            path.append((node, ch))
            node = nxt
        if id not in node.ids:
            return False
        node.ids.remove(id)
        self._count -= 1
        for parent, ch in reversed(path):
            child = parent.children[ch]
            if child.ids or child.children:
                break
            del parent.children[ch]
        return True

    def prefix(self, p: str) -> list[Any]:
        """All ids whose name starts with p (case-insensitive), sorted. Empty p returns all ids."""
        node = self._root
        for ch in self._norm(p):
            node = node.children.get(ch)
            if node is None:
                return []
        out: list[Any] = []
        stack = [node]               # iterative DFS: no recursion limit issues
        while stack:
            cur = stack.pop()
            out.extend(cur.ids)
            stack.extend(cur.children.values())
        return sorted(out)
