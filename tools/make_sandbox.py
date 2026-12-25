"""Generate the parametric sand-table document for the v5 code film.

The sand table is the repo itself: elevation bands are architecture, the river
is the data flow, the road is the render pipeline and the glowing route follows
that road. Everything comes from the numbers below, so the film can be
re-derived from source at any time.

Usage:
    python tools/make_sandbox.py --out codefilm/v5
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random

SEED = 7
TABLE_W = 900.0
TABLE_D = 620.0
BASE_H = 8.0

# Elevation bands, from the sand bed upwards.
TERRACES = [
    # id, cx, cy, rx, ry, exponent, z0, height
    ("terrace_low", 450.0, 310.0, 424.0, 284.0, 3.4, BASE_H, 7.0),
    ("terrace_mid", 248.0, 438.0, 252.0, 150.0, 3.0, BASE_H + 7.0, 13.0),
    ("terrace_ridge", 232.0, 468.0, 148.0, 86.0, 3.0, BASE_H + 20.0, 17.0),
    ("terrace_peak", 210.0, 484.0, 60.0, 34.0, 2.6, BASE_H + 37.0, 13.0),
    ("terrace_east", 726.0, 168.0, 132.0, 86.0, 3.0, BASE_H + 7.0, 16.0),
    ("terrace_east_peak", 734.0, 162.0, 60.0, 36.0, 2.6, BASE_H + 23.0, 11.0),
]

RIVER = [(20.0, 300.0), (140.0, 318.0), (300.0, 296.0), (460.0, 322.0),
         (620.0, 300.0), (760.0, 326.0), (880.0, 308.0)]
ROAD = [(90.0, 120.0), (150.0, 176.0), (206.0, 240.0), (268.0, 292.0),
        (340.0, 306.0), (430.0, 320.0), (520.0, 352.0), (606.0, 398.0),
        (700.0, 438.0), (790.0, 478.0), (860.0, 520.0)]

RIVER_W = 46.0
ROAD_W = 19.0
BRIDGE_X = 430.0

VILLAGE_CENTER = (676.0, 432.0)

HOUSE_SIZE = {
    "house_a": [46.0, 36.0, 30.0],
    "house_b": [36.0, 30.0, 24.0],
    "house_c": [58.0, 42.0, 40.0],
    "hall": [96.0, 58.0, 34.0],
}
ROOF_HEIGHT = {"house_a": 27.0, "house_b": 23.0, "house_c": 33.0, "hall": 38.0}


def superellipse(cx, cy, rx, ry, exponent, count, jitter, rng):
    """Closed irregular loop that still reads as a contour ring."""
    pts = []
    for i in range(count):
        angle = 2.0 * math.pi * i / count
        c, s = math.cos(angle), math.sin(angle)
        px = math.copysign(abs(c) ** (2.0 / exponent), c)
        py = math.copysign(abs(s) ** (2.0 / exponent), s)
        wobble = 1.0 + rng.uniform(-jitter, jitter)
        pts.append([cx + px * rx * wobble, cy + py * ry * wobble])
    return pts


def inside_superellipse(x, y, cx, cy, rx, ry, exponent, margin=1.0):
    dx = abs(x - cx) / (rx * margin)
    dy = abs(y - cy) / (ry * margin)
    return dx ** exponent + dy ** exponent <= 1.0


def ribbon(centerline, width):
    """Simple polygon that traces a ribbon along the centre line."""
    left, right = [], []
    half = width / 2.0
    for i, (x, y) in enumerate(centerline):
        prev = centerline[max(i - 1, 0)]
        nxt = centerline[min(i + 1, len(centerline) - 1)]
        dx, dy = nxt[0] - prev[0], nxt[1] - prev[1]
        length = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / length, dx / length
        left.append([x + nx * half, y + ny * half])
        right.append([x - nx * half, y - ny * half])
    return left + right[::-1]


def distance_to_path(x, y, path):
    best = 1e9
    for i in range(len(path) - 1):
        ax, ay = path[i]
        bx, by = path[i + 1]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy or 1.0
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / length2))
        px, py = ax + dx * t, ay + dy * t
        best = min(best, math.hypot(x - px, y - py))
    return best


def terrain_height(x, y):
    """Top surface height of the sand table at a point."""
    height = BASE_H
    for _id, cx, cy, rx, ry, exponent, z0, h in TERRACES:
        if inside_superellipse(x, y, cx, cy, rx, ry, exponent, 0.99):
            height = max(height, z0 + h)
    return height


def build_objects():
    rng = random.Random(SEED)
    objects = []
    markers = []

    def add(obj):
        objects.append(obj)
        return obj

    # --- sand bed and wooden frame -------------------------------------
    add({"id": "bed", "type": "box", "size": [TABLE_W, TABLE_D, BASE_H], "center": False})
    rails = [
        ("rim_0", [TABLE_W + 56, 28, 22], [-28, -28, BASE_H]),
        ("rim_1", [TABLE_W + 56, 28, 22], [-28, TABLE_D, BASE_H]),
        ("rim_2", [28, TABLE_D, 22], [-28, 0, BASE_H]),
        ("rim_3", [28, TABLE_D, 22], [TABLE_W, 0, BASE_H]),
    ]
    for rid, size, at in rails:
        add({"id": rid, "type": "box", "size": size, "center": False, "translate": at})

    # --- elevation bands ------------------------------------------------
    for tid, cx, cy, rx, ry, exponent, z0, h in TERRACES:
        pts = superellipse(cx, cy, rx, ry, exponent, 48, 0.045, rng)
        add({"id": tid, "type": "extrude", "height": h, "z0": z0,
             "profile": {"outer": [[round(p[0], 2), round(p[1], 2)] for p in pts]}})

    # --- river and road -------------------------------------------------
    add({"id": "river", "type": "extrude", "height": 1.4, "z0": BASE_H + 6.4,
         "profile": {"outer": [[round(p[0], 2), round(p[1], 2)] for p in ribbon(RIVER, RIVER_W)]}})
    add({"id": "road", "type": "extrude", "height": 1.2, "z0": BASE_H + 6.2,
         "profile": {"outer": [[round(p[0], 2), round(p[1], 2)] for p in ribbon(ROAD, ROAD_W)]}})

    # --- bridge over the river -----------------------------------------
    add({"id": "bridge_deck", "type": "box", "size": [64, 26, 5], "center": False,
         "translate": [BRIDGE_X - 32, 307.0, BASE_H + 7.6]})
    for i, dx in enumerate((-26.0, 26.0)):
        add({"id": "bridge_pier_%d" % i, "type": "box", "size": [8, 26, 12], "center": False,
             "translate": [BRIDGE_X + dx - 4, 307.0, BASE_H + 7.6]})

    # --- village: walls, pyramid roofs, hall and tower ------------------
    wall_parts = []
    roof_parts = []
    for kind, size in HOUSE_SIZE.items():
        add({"id": kind, "type": "box", "size": size})
        radius = 0.5 * math.hypot(size[0], size[1]) * 1.04
        add({"id": kind + "_roof", "type": "cone", "radius": radius, "radius_top": 0.0,
             "height": ROOF_HEIGHT[kind], "segments": 4})
    index = 0
    for row in range(4):
        for col in range(4):
            x = VILLAGE_CENTER[0] - 96 + col * 64 + rng.uniform(-9, 9)
            y = VILLAGE_CENTER[1] - 70 + row * 54 + rng.uniform(-9, 9)
            if distance_to_path(x, y, RIVER) < 40:
                continue
            kind = rng.choice(["house_a", "house_b", "house_c"])
            spin = rng.uniform(-24, 24)
            ground = terrain_height(x, y)
            oid = "%s_%d" % (kind, index)
            add({"id": oid, "type": "transform", "target": kind,
                 "translate": [x, y, ground + HOUSE_SIZE[kind][2] / 2.0],
                 "rotate": [0, 0, spin]})
            wall_parts.append(oid)
            rid = "%s_roof_%d" % (kind, index)
            add({"id": rid, "type": "transform", "target": kind + "_roof",
                 "translate": [x, y, ground + HOUSE_SIZE[kind][2]],
                 "rotate": [0, 0, spin + 45]})
            roof_parts.append(rid)
            index += 1
    add({"id": "hall_at", "type": "transform", "target": "hall",
         "translate": [VILLAGE_CENTER[0] - 10, VILLAGE_CENTER[1] + 82,
                       terrain_height(*VILLAGE_CENTER) + HOUSE_SIZE["hall"][2] / 2.0],
         "rotate": [0, 0, 6]})
    wall_parts.append("hall_at")
    add({"id": "hall_roof_at", "type": "transform", "target": "hall_roof",
         "translate": [VILLAGE_CENTER[0] - 10, VILLAGE_CENTER[1] + 82,
                       terrain_height(*VILLAGE_CENTER) + HOUSE_SIZE["hall"][2]],
         "rotate": [0, 0, 51]})
    roof_parts.append("hall_roof_at")
    add({"id": "tower", "type": "cylinder", "radius": 11, "height": 58, "segments": 12})
    add({"id": "tower_at", "type": "transform", "target": "tower",
         "translate": [VILLAGE_CENTER[0] + 74, VILLAGE_CENTER[1] - 80,
                       terrain_height(*VILLAGE_CENTER) + 0.5]})
    wall_parts.append("tower_at")
    add({"id": "village", "type": "union", "parts": wall_parts})
    add({"id": "village_roofs", "type": "union", "parts": roof_parts})

    # --- forest ---------------------------------------------------------
    add({"id": "tree", "type": "cone", "radius": 9.5, "radius_top": 0.0, "height": 30, "segments": 8})
    tree_parts = []
    attempts = 0
    while len(tree_parts) < 64 and attempts < 6000:
        attempts += 1
        x = rng.uniform(30, TABLE_W - 30)
        y = rng.uniform(30, TABLE_D - 30)
        if not inside_superellipse(x, y, 450, 310, 424, 284, 3.4, 0.97):
            continue
        if distance_to_path(x, y, ROAD) < 34 or distance_to_path(x, y, RIVER) < 34:
            continue
        if math.hypot(x - VILLAGE_CENTER[0], y - VILLAGE_CENTER[1]) < 118:
            continue
        scale = rng.uniform(0.7, 1.4)
        oid = "tree_at_%d" % len(tree_parts)
        add({"id": oid, "type": "transform", "target": "tree",
             "translate": [x, y, terrain_height(x, y) + 0.5],
             "scale": [scale, scale, scale],
             "rotate": [0, 0, rng.uniform(0, 360)]})
        tree_parts.append(oid)
    add({"id": "forest", "type": "union", "parts": tree_parts})

    # --- scattered props: a real table is never empty --------------------
    add({"id": "chip", "type": "box", "size": [7, 5, 4]})
    chip_parts = []
    attempts = 0
    while len(chip_parts) < 150 and attempts < 9000:
        attempts += 1
        x = rng.uniform(24, TABLE_W - 24)
        y = rng.uniform(24, TABLE_D - 24)
        if not inside_superellipse(x, y, 450, 310, 424, 284, 3.4, 0.97):
            continue
        if distance_to_path(x, y, ROAD) < 26 or distance_to_path(x, y, RIVER) < 26:
            continue
        if math.hypot(x - VILLAGE_CENTER[0], y - VILLAGE_CENTER[1]) < 70:
            continue
        scale = rng.uniform(0.5, 1.7)
        oid = "chip_at_%d" % len(chip_parts)
        add({"id": oid, "type": "transform", "target": "chip",
             "translate": [x, y, terrain_height(x, y) + 1.0],
             "scale": [scale, scale * rng.uniform(0.7, 1.2), scale * rng.uniform(0.5, 1.0)],
             "rotate": [rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 360)]})
        chip_parts.append(oid)
    add({"id": "chips", "type": "union", "parts": chip_parts})

    add({"id": "tuft", "type": "cone", "radius": 6.5, "radius_top": 0.0, "height": 16, "segments": 6})
    tuft_parts = []
    attempts = 0
    while len(tuft_parts) < 90 and attempts < 9000:
        attempts += 1
        x = rng.uniform(30, TABLE_W - 30)
        y = rng.uniform(30, TABLE_D - 30)
        if not inside_superellipse(x, y, 450, 310, 424, 284, 3.4, 0.97):
            continue
        if distance_to_path(x, y, ROAD) < 30 or distance_to_path(x, y, RIVER) < 30:
            continue
        if math.hypot(x - VILLAGE_CENTER[0], y - VILLAGE_CENTER[1]) < 80:
            continue
        scale = rng.uniform(0.7, 1.5)
        oid = "tuft_at_%d" % len(tuft_parts)
        add({"id": oid, "type": "transform", "target": "tuft",
             "translate": [x, y, terrain_height(x, y) + 0.4],
             "scale": [scale, scale * rng.uniform(0.8, 1.6), scale],
             "rotate": [0, 0, rng.uniform(0, 360)]})
        tuft_parts.append(oid)
    add({"id": "tufts", "type": "union", "parts": tuft_parts})

    add({"id": "stake", "type": "cylinder", "radius": 1.3, "height": 34, "segments": 6})
    stake_parts = []
    for i in range(26):
        angle = rng.uniform(0, math.tau)
        radius = rng.uniform(180, 430)
        x = 450 + math.cos(angle) * radius
        y = 310 + math.sin(angle) * radius * 0.62
        if not inside_superellipse(x, y, 450, 310, 424, 284, 3.4, 0.95):
            continue
        if distance_to_path(x, y, ROAD) < 24 or distance_to_path(x, y, RIVER) < 24:
            continue
        oid = "stake_at_%d" % i
        add({"id": oid, "type": "transform", "target": "stake",
             "translate": [x, y, terrain_height(x, y) + 0.5],
             "rotate": [rng.uniform(-4, 4), rng.uniform(-4, 4), 0]})
        stake_parts.append(oid)
    add({"id": "stakes", "type": "union", "parts": stake_parts})

    # --- outposts on the ridge -----------------------------------------
    add({"id": "bunker", "type": "cylinder", "radius": 15, "height": 13, "segments": 12})
    add({"id": "mast", "type": "cylinder", "radius": 2.4, "height": 58, "segments": 8})
    outpost_parts = []
    posts = [(176, 452), (236, 498), (298, 466), (214, 430)]
    for i, (x, y) in enumerate(posts):
        base = terrain_height(x, y)
        bid = "bunker_at_%d" % i
        add({"id": bid, "type": "transform", "target": "bunker",
             "translate": [x, y, base + 1.0], "rotate": [0, 0, i * 27]})
        outpost_parts.append(bid)
        mid = "mast_at_%d" % i
        add({"id": mid, "type": "transform", "target": "mast",
             "translate": [x + 12, y + 6, base + 1.0]})
        outpost_parts.append(mid)
    add({"id": "outposts", "type": "union", "parts": outpost_parts})

    # --- HUD markers ----------------------------------------------------
    markers.append({"code": "M-00", "label": "GENESIS", "x": ROAD[0][0], "y": ROAD[0][1], "z": terrain_height(*ROAD[0]) + 26})
    markers.append({"code": "M-03", "label": "FERRY", "x": BRIDGE_X, "y": 313.0, "z": terrain_height(BRIDGE_X, 313.0) + 26})
    markers.append({"code": "M-07", "label": "VILLAGE", "x": VILLAGE_CENTER[0], "y": VILLAGE_CENTER[1], "z": terrain_height(*VILLAGE_CENTER) + 34})
    markers.append({"code": "M-11", "label": "RIDGE", "x": 236.0, "y": 470.0, "z": terrain_height(236.0, 470.0) + 34})
    markers.append({"code": "M-16", "label": "FRAME 1284", "x": ROAD[-1][0], "y": ROAD[-1][1], "z": terrain_height(*ROAD[-1]) + 26})

    return objects, markers


def build_route():
    """The glowing pipeline route: the road centre line lifted above the table."""
    route = []
    for x, y in ROAD:
        route.append([round(x, 2), round(y, 2), round(terrain_height(x, y) + 3.4, 2)])
    length = 0.0
    cumulative = []
    for i, (x, y, z) in enumerate(route):
        if i:
            length += math.hypot(x - route[i - 1][0], y - route[i - 1][1])
        cumulative.append(round(length, 2))
    return route, cumulative


def main(argv=None):
    parser = argparse.ArgumentParser(description="build the sand table document")
    parser.add_argument("--out", default="codefilm/v5")
    args = parser.parse_args(argv)

    out_dir = os.path.abspath(args.out)
    assets_dir = os.path.join(out_dir, "assets")
    os.makedirs(assets_dir, exist_ok=True)

    objects, markers = build_objects()
    doc = {
        "schema": "agentcad/1",
        "kind": "solid",
        "name": "sandbox",
        "units": "mm",
        "objects": objects,
    }
    doc_path = os.path.join(out_dir, "sandbox.solid.json")
    with open(doc_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")

    route, cumulative = build_route()
    meta = {
        "route": route,
        "routeLength": cumulative[-1] if cumulative else 0.0,
        "markers": markers,
        "table": {"width": TABLE_W, "depth": TABLE_D, "bed": BASE_H},
    }
    meta_path = os.path.join(assets_dir, "route.json")
    with open(meta_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(meta, fh, ensure_ascii=False, indent=1)
        fh.write("\n")

    print("objects=%d markers=%d route_len=%.1f" % (len(objects), len(markers), meta["routeLength"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
