"""Run agentcad-K1's real build over the three demo solids and print a trace.

This is the bridge the cad-demo film captures into its terminal layer: it calls
the AI-native CAD project (D:/projects/agentcad-K1) as a library, builds every
example part into a throwaway directory, and prints one short line per part
straight from agentcad's own build report (triangle count, vertex count,
watertight flag). No numbers are typed by hand.

Usage:
    python tools/cad_trace.py [--agentcad <dir>] [--examples flange,pattern,boolean]
"""
from __future__ import annotations

import argparse
import os
import sys
import tempfile


def find_agentcad(explicit):
    candidates = [
        explicit,
        os.environ.get("AGENTCAD_DIR"),
        os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "..", "agentcad-K1"),
        r"D:\projects\agentcad-K1",
    ]
    for path in candidates:
        if path and os.path.isfile(os.path.join(path, "agentcad", "build.py")):
            return os.path.abspath(path)
    raise SystemExit("agentcad-K1 not found; pass --agentcad <dir>")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--agentcad", default=None)
    parser.add_argument("--examples", default="flange,pattern,boolean")
    args = parser.parse_args()

    root = find_agentcad(args.agentcad)
    sys.path.insert(0, root)
    from agentcad.model import load
    from agentcad.build import build

    names = [n.strip() for n in args.examples.split(",") if n.strip()]
    print("agentcad-K1  ·  %d solids  ·  build trace" % len(names))
    print("")

    total_tri = 0
    watertight = 0
    built = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name in names:
            path = os.path.join(root, "examples", name + ".solid.json")
            doc = load(path)
            report = build(doc, out_dir=os.path.join(tmp, name), formats=("obj",))
            payload = report.to_dict()
            if not payload.get("ok"):
                print("%-8s FAILED" % name)
                continue
            built += 1
            for part in payload["stats"]["parts"]:
                mesh = part.get("mesh") or {}
                tri = int(mesh.get("triangles") or 0)
                verts = int(mesh.get("vertices") or 0)
                tight = bool(mesh.get("watertight"))
                total_tri += tri
                watertight += 1 if tight else 0
                print("%-8s %-9s %5d tri  %4d v  %s" % (
                    name, part.get("type", "?"), tri, verts, "watertight" if tight else "open shell"))

    print("")
    print("built %d/%d  ·  %d tri  ·  watertight %d  ->  OBJ ready" % (
        built, len(names), total_tri, watertight))


if __name__ == "__main__":
    main()
