#!/usr/bin/env python3
"""Read direct instance geometry from a trusted GDSII or OASIS stream.

No OA session, technology file, layer mapping, design project or prior plan is
opened. Coordinates and extents are integer file database units (DBU).
"""
import argparse
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import re
import sys
import unicodedata
import zlib

MAX_STREAM = 512 * 1024 * 1024
MAX_REPORT = 32 * 1024 * 1024
MAX_ROWS = 65536
ORIENT = ("R0", "R90", "R180", "R270", "MX", "MXR90", "MY", "MYR90")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def label(value, field):
    require(isinstance(value, str) and 0 < len(value) <= 512
            and value == value.strip()
            and not any(unicodedata.category(c).startswith("C")
                        or c in "\ufffd\u2028\u2029" for c in value),
            f"{field} must be a non-empty, unambiguous text label")
    return value


def property_key(value):
    if value is None:
        return None
    if isinstance(value, str) and re.fullmatch(r"[0-9]+", value):
        require(len(value) < 11 and (len(value) == 1 or value[0] != "0"),
                "ambiguous numeric property ID")
        value = int(value)
    if type(value) is int:
        require(0 <= value <= 2147483647, "invalid property ID")
        return value
    value = label(value, "property key")
    require(not re.fullmatch(r"[+-]?[0-9]+", value), "ambiguous numeric property ID")
    return value


def read_input(path):
    path = Path(path)
    require(path.is_file() and 0 < path.stat().st_size <= MAX_STREAM, "empty or oversized input file")
    with path.open("rb") as f:
        blob = f.read(MAX_STREAM + 1)
    require(len(blob) <= MAX_STREAM, "oversized input file")
    digest = hashlib.sha256(blob).hexdigest()
    if blob.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=io.BytesIO(blob)) as stream:
            blob = stream.read(MAX_STREAM + 1)
        require(len(blob) <= MAX_STREAM, "expanded stream exceeds 512 MiB")
    if blob.startswith(b"\x00\x06\x00\x02"):
        fmt = "GDS2"
    elif blob.startswith(b"%SEMI-OASIS\r\n"):
        fmt = "OASIS"
    else:
        raise ValueError("expected GDSII or OASIS bytes, optionally wrapped once in gzip")
    return fmt, digest, blob


def box_values(box, field):
    require(not box.empty() and box.left < box.right and box.bottom < box.top,
            f"{field} is empty or has zero area")
    return [box.left, box.bottom, box.right, box.top]


def transformed_box(local, transform):
    # Compute in unbounded Python integers to catch wrapped KLayout coordinates.
    x0, y0, x1, y1 = local
    a, b = transform.disp.x, transform.disp.y
    if transform.is_mirror():
        y0, y1 = -y1, -y0
    for _ in range(transform.angle):
        x0, y0, x1, y1 = -y1, x0, -y0, x1
    return [x0 + a, y0 + b, x1 + a, y1 + b]


def read_stream(path, top, name_property=None):
    import klayout.db as db
    top = label(top, "top")
    key = property_key(name_property)
    fmt, digest, blob = read_input(path)
    if fmt == "GDS2":
        require(key is None or type(key) is int, "GDSII requires a numeric property ID")
    layout = db.Layout()
    opts = db.LoadLayoutOptions()
    opts.properties_enabled = True
    opts.text_enabled = True
    opts.oasis_read_all_properties = True
    layout.read_bytes(blob, opts)
    del blob
    require(math.isfinite(layout.dbu) and layout.dbu > 0, "invalid stream database unit")
    root = layout.cell(top)
    require(root is not None and root.is_top() and root.name == top,
            "specified cell is absent or not a layout root")
    pending, visited = [root], set()
    while pending:
        c = pending.pop()
        if c.cell_index() in visited:
            continue
        visited.add(c.cell_index())
        require(not c.is_ghost_cell(), f"unresolved cell reference: {c.name}")
        pending.extend(layout.cell(i) for i in c.each_child_cell() if i not in visited)
    shapes = sum(root.shapes(i).size() for i in layout.layer_indices())
    rows, seen = [], set()
    for i, inst in enumerate(root.each_inst(), 1):
        require(i <= MAX_ROWS, "too many direct instances")
        require(not inst.is_regular_array() and inst.size() == 1,
                f"top instance {i} is an array or repetition; export scalar references")
        require(not inst.is_complex(), f"top instance {i} has magnification or a non-orthogonal angle")
        trans = inst.trans
        master = label(inst.cell.name, "master")
        local = box_values(inst.cell.bbox(), f"master {master}")
        box = box_values(inst.bbox(), f"instance {i}")
        require(box == transformed_box(local, trans),
                f"instance {i} has an inconsistent or overflowing transformed box")
        pad = None if key is None else inst.property(key)
        if pad is not None:
            pad = label(pad, f"instance {i} name property")
            require(pad not in seen, f"duplicate instance name in property {key}: {pad}")
            seen.add(pad)
        rows.append({"pad": pad, "master": master, "orient": ORIENT[trans.rot],
                     "origin": [trans.disp.x, trans.disp.y], "masterBox": local, "box": box})
    require(rows, "selected root has no direct instances; check the top and stream hierarchy")
    rows.sort(key=lambda t: (t["pad"] is None, t["pad"] or "", t["master"], t["orient"],
                             t["origin"], t["box"]))
    return {"schema": "pinplan-stream/1", "format": fmt, "reader": "KLayout " + db.__version__,
            "sourceSha256": digest, "top": top, "dbuUm": layout.dbu, "topShapes": shapes,
            "nameProperty": key, "rows": rows, "nativeVerified": False, "approved": False}


def save_report(report, path):
    raw = (json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")
    require(len(raw) <= MAX_REPORT, "report exceeds 32 MiB")
    with Path(path).open("xb") as f:
        f.write(raw)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("stream", type=Path, help="trusted .gds/.oas, optionally gzip compressed")
    parser.add_argument("--top", required=True, help="exact root cell name")
    parser.add_argument("--out", type=Path, required=True, help="new, not-yet-existing JSON file")
    parser.add_argument("--name-property", metavar="ID_OR_KEY",
                        help="explicit GDS numeric ID or OASIS property name; default ignores all labels")
    args = parser.parse_args(argv)
    try:
        require(not args.out.exists() and not args.out.is_symlink(),
                "output already exists; choose a fresh file")
        report = read_stream(args.stream, args.top, args.name_property)
        save_report(report, args.out)
    except (ValueError, RuntimeError, TypeError, OSError, ImportError, EOFError,
            OverflowError, zlib.error) as error:
        print(f"PinPlan stream: {error}", file=sys.stderr)
        return 1
    count = len(report["rows"])
    named = sum(t["pad"] is not None for t in report["rows"])
    print(f'{report["format"]} · {count} direct instances · {named} named · '
          f'{report["topShapes"]} top shapes · geometry only, no OA verification')
    return 0


if __name__ == "__main__":
    sys.exit(main())
