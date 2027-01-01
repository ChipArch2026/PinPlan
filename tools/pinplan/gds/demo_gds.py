#!/usr/bin/env python3
"""Create an original, deterministic GDS smoke fixture using synthetic layer numbers."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import klayout.db as k


def fixture(case="connected"):
    if case not in ("connected", "open", "short", "missing", "oversize"):
        raise ValueError("unknown fixture case")
    layout = k.Layout()
    layout.dbu = 0.001
    top = layout.create_cell("DEMO")
    parent = layout.create_cell("WRAP")
    leaf = layout.create_cell("LEAF")
    low = layout.layer(201, 2)
    high = layout.layer(202, 2)
    cut = layout.layer(203, 7)
    leaf.shapes(low).insert(k.Box(0, 0, 100, 200))
    leaf.shapes(high).insert(k.Box(25, 150, 55, 350))
    leaf.shapes(cut).insert(k.Box(33, 170, 47, 190) if case != "open" else k.Box(33, 45, 47, 65))
    # Labels are identical, even though no conductor runs between the two instances.
    leaf.shapes(low).insert(k.Text("SAME_LABEL", k.Trans(30, 50)))
    leaf.shapes(high).insert(k.Text("SAME_LABEL", k.Trans(35, 300)))
    parent.insert(k.CellInstArray(leaf.cell_index(), k.Trans(1, False, 300, 500)))
    for x in (1000, 3000):
        top.insert(k.CellInstArray(parent.cell_index(), k.Trans(0, False, x, 10)))
    if case == "short":
        top.shapes(low).insert(k.Box(1250, 540, 3260, 560))
    if case == "oversize":
        top.insert(k.CellInstArray(leaf.cell_index(), k.Trans(), k.Vector(300, 0), k.Vector(0, 400), 3000, 3000))
    options = k.SaveLayoutOptions()
    options.format = "GDS2"
    options.gds2_write_timestamps = False
    data = bytes(layout.write_bytes(options))
    points = []
    for name, shift in (("A", 0), ("B", 2000)):
        for i, (term, metal, x, y) in enumerate((
                ("bottom", "L1", 1265, 560), ("bottom", "L1", 1200, 555), ("top", "L2", 1010, 550))):
            points.append(dict(id=f"{name}{i}", net=name, terminal=term, layer=metal, x=x + shift, y=y))
    request = dict(schema="pinplan-gds-request/v1", source=f"Original synthetic {case} fixture",
                   top=top.name, dbu=layout.dbu, sha256=hashlib.sha256(data).hexdigest(),
                   layers=[dict(name="L1", layer=201, datatype=2), dict(name="L2", layer=202, datatype=2)],
                   vias=[dict(name="V12", layer=203, datatype=99 if case == "missing" else 7, lower="L1", upper="L2")],
                   points=points, isolation=[dict(a="A", b="B")])
    return data, request


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="new directory, must not already exist")
    parser.add_argument("--case", default="connected", choices=["connected", "open", "short", "missing"])
    args = parser.parse_args()
    dataset, query = fixture(args.case)
    args.out.mkdir(exist_ok=False)
    with (args.out / "demo.gds").open("xb") as file:
        file.write(dataset)
    with (args.out / "demo.request.json").open("xb") as file:
        file.write((json.dumps(query, indent=2) + "\n").encode())
