"""Compose the agentcad-K1 demo models into one multi-part asset for the film.

Reads the three OBJ imports produced by tools/obj2asset.mjs (flange, pattern,
cut) and lays them out as one model so scene3d can light them together:
  - flange   left front, a turned disc with hub
  - pattern  right, a plate with six bosses on a bolt circle
  - cut      stacked on the pattern plate, showing the boolean slot
All coordinates in model millimetres (Z-up), matching the asset contract.
"""
import json

ROOT = "codefilm/cad-demo/assets/"


def load(name):
    return json.load(open(ROOT + name + ".json", encoding="utf-8"))


def shift(part, dx, dy, dz=0.0):
    out = part["positions"][:]
    for i in range(0, len(out), 3):
        out[i] += dx
        out[i + 1] += dy
        out[i + 2] += dz
    return {"positions": out, "normals": part["normals"][:], "indices": part["indices"][:]}


flange = load("flange")
pattern = load("pattern")
cut = load("cut")

def stand(part, dx, dy, dz):
    """Rotate a lying plate about X so its top face looks at the camera.

    (x, y, z) -> (x, z, span - y): the plate's 120x60 face becomes an upright
    board (x, z), its 8 mm thickness becomes depth (y). Normals ride the same
    proper rotation, so the n-gon winding stays valid.
    """
    pos = part["positions"]
    nor = part["normals"]
    out_p = []
    out_n = []
    for i in range(0, len(pos), 3):
        out_p += [pos[i] + dx, pos[i + 2] + dy, 60.0 - pos[i + 1] + dz]
        out_n += [nor[i], nor[i + 2], -nor[i + 1]]
    return {"positions": out_p, "normals": out_n, "indices": part["indices"][:]}


# Exploded stack, vertical: 9:16 frame is tall, and a parts-explosion reads as
# deliberate CAD language. Floor is model z=0; flange rests on it, then the two
# boolean states hang above: pattern (bosses up) and the bracket cut stood
# upright so its bore + slot face the lens instead of reading as an edge-on sliver.
parts = {
    "flange": shift(flange["parts"]["flange"], 0, 0, 0),            # x -60..60, y -60..60, z 0..40
    "pattern": shift(pattern["parts"]["pattern"], -60, -30, 100),   # centered on x, y; z 100..124
    "cut": stand(cut["parts"]["cut"], -60, -4, 150),                # upright board; face at y=+4; z 150..210
}

bbox = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
for part in parts.values():
    pos = part["positions"]
    for i in range(0, len(pos), 3):
        for c in range(3):
            v = pos[i + c]
            if v < bbox[c]:
                bbox[c] = v
            if v > bbox[c + 3]:
                bbox[c + 3] = v
asset = {
    "schema": "agentcad/1",
    "units": "mm",
    "parts": parts,
    "bbox": bbox,
    "imported": True,
    "source": "agentcad-K1",
}
json.dump(asset, open(ROOT + "models.json", "w", encoding="utf-8"))
print("bbox", [round(v, 1) for v in bbox], "parts", list(parts))
