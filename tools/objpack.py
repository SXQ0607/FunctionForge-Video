"""Pack agentcad OBJ exports into one JSON geometry manifest for the film.

The film never parses OBJ in the browser: the browser reads a flat, inspectable
JSON of positions, normals and indices, one entry per part. Faces are expanded
per (vertex, normal) pair, so shared vertices with flat normals stay correct.

Usage:
    python tools/objpack.py --indir codefilm/v5/out --meta codefilm/v5/assets/route.json \
        --out codefilm/v5/assets/sandbox.json
"""

from __future__ import annotations

import argparse
import json
import os


def parse_obj(path):
    """Read one OBJ into flat position / normal arrays plus an index list."""
    positions = []
    normals = []
    indices = []
    expanded_pos = []
    expanded_nrm = []
    lookup = {}
    for line in open(path, "r", encoding="utf-8"):
        if line.startswith("v "):
            positions.append([float(v) for v in line.split()[1:4]])
        elif line.startswith("vn "):
            normals.append([float(v) for v in line.split()[1:4]])
        elif line.startswith("f "):
            for ref in line.split()[1:]:
                chunks = ref.split("/")
                v_idx = int(chunks[0])
                n_idx = int(chunks[1]) if len(chunks) > 1 and chunks[1] else 0
                key = (v_idx, n_idx)
                slot = lookup.get(key)
                if slot is None:
                    slot = len(expanded_pos)
                    lookup[key] = slot
                    expanded_pos.append(positions[v_idx - 1])
                    expanded_nrm.append(normals[n_idx - 1] if n_idx else [0.0, 0.0, 1.0])
                indices.append(slot)
    flat_pos = [c for p in expanded_pos for c in p]
    flat_nrm = [c for n in expanded_nrm for c in n]
    return flat_pos, flat_nrm, indices


def main(argv=None):
    parser = argparse.ArgumentParser(description="pack OBJ parts into one JSON manifest")
    parser.add_argument("--indir", required=True)
    parser.add_argument("--meta", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)

    parts = {}
    bbox = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
    for name in sorted(os.listdir(args.indir)):
        if not name.endswith(".obj"):
            continue
        key = name[:-4]
        positions, normals, indices = parse_obj(os.path.join(args.indir, name))
        if not positions:
            continue
        parts[key] = {"positions": positions, "normals": normals, "indices": indices}
        for i in range(0, len(positions), 3):
            for axis in range(3):
                value = positions[i + axis]
                bbox[axis] = min(bbox[axis], value)
                bbox[axis + 3] = max(bbox[axis + 3], value)

    with open(args.meta, "r", encoding="utf-8") as fh:
        meta = json.load(fh)

    manifest = {
        "units": "mm",
        "parts": parts,
        "bbox": bbox,
        "route": meta.get("route", []),
        "routeLength": meta.get("routeLength", 0),
        "markers": meta.get("markers", []),
        "table": meta.get("table", {}),
    }
    with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(manifest, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")

    total = sum(len(p["indices"]) // 3 for p in parts.values())
    print("parts=%d triangles=%d bytes=%d" % (len(parts), total, os.path.getsize(args.out)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
