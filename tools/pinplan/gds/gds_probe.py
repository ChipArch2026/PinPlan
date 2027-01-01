#!/usr/bin/env python3
"""Read-only, geometry-only hierarchical GDS connectivity observations for PinPlan.
Inputs are a trusted project GDS (possibly gzipped) and an explicit, bounded JSON request.
No net labels, implicit globals, inferred routes, PDK defaults or reference netlist joins.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import sys
import unicodedata

MAX_JSON = 8 * 1024 * 1024
MAX_STREAM = 512 * 1024 * 1024
MAX_POINTS = 50_000
MAX_HITS = 8_192
MAX_NETS = 2_048
MAX_PAIRS = 4_096
MAX_REFS = 5_000_000
MAX_SHAPES = 12_000_000
MAX_CELLS = 100_000
MAX_DEPTH = 64
MAX_COORD = 2_147_483_647
MAX_REPORT = 32 * 1024 * 1024
REQUEST_KEYS = {"schema", "source", "top", "dbu", "sha256", "layers", "vias", "points", "isolation"}


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def exact(obj, keys, label):
    require(type(obj) is dict and obj.keys() == keys,
            f"{label} must contain exactly {', '.join(sorted(keys))}")


def safe(s, label, maximum=128):
    require(type(s) is str and 0 < len(s) <= maximum and s.strip() == s and
            not any(unicodedata.category(c) in {"Cc", "Cf", "Cs", "Zl", "Zp"} for c in s)
            and not unicodedata.normalize("NFKC", s).startswith(("=", "+", "-", "@")),
            f"invalid {label}")
    return s


def unique_pairs(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def no_constant(value):
    raise ValueError("nonfinite JSON value")


def validate(q):
    exact(q, REQUEST_KEYS, "request")
    require(q["schema"] == "pinplan-gds-request/v1", "unsupported request schema")
    safe(q["source"], "source", 512)
    safe(q["top"], "top cell", 256)
    require(type(q["sha256"]) is str and re.fullmatch("[0-9a-f]{64}", q["sha256"]),
            "sha256 must be 64 lowercase hex characters")
    require(type(q["dbu"]) in (float, int) and 1e-9 <= q["dbu"] <= 1000,
            "dbu must be micrometres per integer database unit")
    for field, low, high in (("layers", 1, 32), ("vias", 0, 32),
                             ("points", 1, MAX_POINTS), ("isolation", 0, MAX_PAIRS)):
        require(type(q[field]) is list and low <= len(q[field]) <= high,
                f"{field} must have {low}..{high} entries")
    layer_names = set()
    used_names = set()
    physical = set()
    for group in ("layers", "vias"):
        for layer in q[group]:
            keys = {"name", "layer", "datatype"}
            if group == "vias":
                keys |= {"lower", "upper"}
            exact(layer, keys, group)
            name = safe(layer["name"], "layer name", 64)
            require(re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_.-]*", name), "bad layer identifier")
            require(name not in used_names, "duplicate layer or via name")
            pair = (layer["layer"], layer["datatype"])
            require(all(type(v) is int and 0 <= v <= 65535 for v in pair),
                    "layer and datatype must be unsigned 16-bit integers")
            require(pair not in physical, "duplicate layer/datatype pair")
            used_names.add(name)
            physical.add(pair)
            if group == "layers":
                layer_names.add(name)
            else:
                lo, hi = layer["lower"], layer["upper"]
                require(type(lo) is type(hi) is str and lo in layer_names and hi in layer_names and lo != hi,
                        "via must refer to two distinct declared conductors")
    point_ids, locations, nets = set(), set(), set()
    for point in q["points"]:
        exact(point, {"id", "net", "terminal", "layer", "x", "y"}, "point")
        for field in ("id", "net", "terminal", "layer"):
            safe(point[field], "point " + field)
        require(point["layer"] in layer_names, "points must use a declared conductor")
        require(all(type(v) is int and abs(v) <= MAX_COORD for v in (point["x"], point["y"])),
                "coordinates must be signed integer database units")
        loc = tuple(point[k] for k in ("net", "layer", "x", "y"))
        require(point["id"] not in point_ids and loc not in locations,
                "duplicate point id or duplicate location on the same net")
        point_ids.add(point["id"])
        locations.add(loc)
        nets.add(point["net"])
    require(len(nets) <= MAX_NETS, "too many requested nets")
    seen = set()
    for pair in q["isolation"]:
        exact(pair, {"a", "b"}, "isolation pair")
        a, b = pair["a"], pair["b"]
        require(type(a) is type(b) is str and a in nets and b in nets and a != b,
                "isolation must name two distinct requested nets")
        key = frozenset((a, b))
        require(key not in seen, "duplicate or reversed isolation pair")
        seen.add(key)


def read_request(path):
    require(path.is_file(), "request must be a regular file")
    with path.open("rb") as f:
        blob = f.read(MAX_JSON + 1)
    require(len(blob) <= MAX_JSON, "request exceeds 8 MiB")
    q = json.loads(blob.decode("utf-8-sig"), object_pairs_hook=unique_pairs, parse_constant=no_constant)
    validate(q)
    return q, hashlib.sha256(blob).hexdigest()


def digest(stream, header=False):
    h = hashlib.sha256()
    used = 0
    while block := stream.read(1024 * 1024):
        if not used and header:
            require(block[:4] == b"\x00\x06\x00\x02", "expected a binary GDSII stream")
        used += len(block)
        require(used <= MAX_STREAM, "GDS stream or file exceeds 512 MiB")
        h.update(block)
    require(used > 0, "empty input file")
    return h.hexdigest()


def gds_hashes(path):
    require(path.is_file() and path.stat().st_size <= MAX_STREAM, "expected a regular GDS file up to 512 MiB")
    with path.open("rb") as f:
        compressed = f.read(2) == b"\x1f\x8b"
        f.seek(0)
        file_hash = digest(f, not compressed)
        if not compressed:
            return file_hash, file_hash
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as unzipped:
            return file_hash, digest(unzipped, True)


def shape_counts(layout, root, indices):
    """Count selected geometry and expanded references before building hierarchical nets."""
    active = set(root.called_cells())
    active.add(root.cell_index())
    require(len(active) <= MAX_CELLS, "too many reachable cells")
    totals = {}
    for ci in layout.each_cell_bottom_up():
        if ci not in active:
            continue
        cell = layout.cell(ci)
        require(not cell.is_ghost_cell(), "unresolved GDS cell reference")
        counts = [0 if i is None else cell.shapes(i).size() for i in indices]
        refs = 0
        depth = 1
        for inst in cell.each_inst():
            multiplicity = inst.size()
            child_counts, child_refs, child_depth = totals[inst.cell_index]
            refs += multiplicity * (child_refs + 1)
            depth = max(depth, child_depth + 1)
            require(refs <= MAX_REFS and depth <= MAX_DEPTH, "expanded reference or hierarchy limit exceeded")
            for j, value in enumerate(child_counts):
                counts[j] += value * multiplicity
        require(sum(counts) <= MAX_SHAPES, "expanded geometry limit exceeded")
        totals[ci] = (counts, refs, depth)
    return totals[root.cell_index()][0]


def extract(k, gds_path, q):
    definitions = q["layers"] + q["vias"]
    opts, mapping = k.LoadLayoutOptions(), k.LayerMap()
    opts.text_enabled = False
    opts.properties_enabled = False
    for i, spec in enumerate(definitions):
        mapping.map(k.LayerInfo(spec["layer"], spec["datatype"]), i)
    opts.set_layer_map(mapping, False)
    layout = k.Layout()
    layout.read(str(gds_path), opts)
    require(layout.cells() <= MAX_CELLS, "too many GDS cells")
    require(math.isclose(layout.dbu, q["dbu"], rel_tol=1e-12, abs_tol=0.0), "GDS dbu does not match request")
    root = layout.cell(q["top"])
    require(root is not None and root.is_top(), "explicit top must name a GDS root cell")
    indices = [layout.find_layer(d["layer"], d["datatype"]) for d in definitions]
    counts = shape_counts(layout, root, indices)
    observed = [dict(d, shapes=n) for d, n in zip(definitions, counts, strict=True)]
    ex = k.LayoutToNetlist(k.RecursiveShapeIterator(layout, root, []))
    ex.threads = 1
    # Without this option, KLayout can omit a hierarchy path for disconnected instances.
    ex.include_floating_subcircuits = True
    regions = {}
    for i, spec in zip(indices, observed, strict=True):
        if not spec["shapes"]:
            continue
        name = spec["name"]
        region = ex.make_polygon_layer(i, name)
        regions[name] = region
        if "lower" not in spec:
            ex.connect(region)
        elif spec["lower"] in regions and spec["upper"] in regions:
            ex.connect(regions[spec["lower"]], region)
            ex.connect(region, regions[spec["upper"]])
    components, codes, cache = [], {}, {}
    if any(d["shapes"] for d in observed[:len(q["layers"])]):
        ex.extract_netlist()
        ex.check_extraction_errors()

    def probe(layer, x, y):
        if layer not in regions:
            return None
        branches = []
        net = ex.probe_net(regions[layer], k.Point(x, y), branches)
        if net is None:
            return None
        circuit = net.circuit().name
        require(all(b is not None for b in branches) and (branches or circuit == root.name),
                "cannot identify hierarchical net path")
        unique = (circuit, tuple(b.id() for b in branches), net.cluster_id)
        if unique not in codes:
            require(len(components) < MAX_HITS, "too many probed components")
            # Returned nets can live below the chosen root. Transform the recursive net
            # geometry, not only the sample points, into the root's coordinate system.
            transform = k.DCplxTrans()
            for b in branches:
                transform *= b.trans
            matrix = k.ICplxTrans.from_dtrans(transform, layout.dbu)
            bounds = k.Box()
            for region in regions.values():
                bounds += ex.shapes_of_net(net, region, True, matrix).bbox()
            require(not bounds.empty(), "empty component geometry")
            code = len(components) + 1
            codes[unique] = code
            components.append({"id": code, "bbox": [bounds.left, bounds.bottom, bounds.right, bounds.top], "points": 0})
        return codes[unique]

    points = []
    for p in q["points"]:
        key = (p["layer"], p["x"], p["y"])
        if key not in cache:
            cache[key] = probe(*key)
        code = cache[key]
        if code is not None:
            part = components[code - 1]
            x0, y0, x1, y1 = part["bbox"]
            require(x0 <= p["x"] <= x1 and y0 <= p["y"] <= y1, "probe lies outside transformed component")
            part["points"] += 1
        points.append(dict(p, component=code))
    return observed, points, components


def classify(points, isolation, incomplete):
    groups = defaultdict(list)
    for p in points:
        groups[p["net"]].append(p)
    nets = {}
    for name, pts in groups.items():
        terminals = len({p["terminal"] for p in pts})
        missing = sum(p["component"] is None for p in pts)
        common = sorted({p["component"] for p in pts} - {None})
        if incomplete:
            state = "unknown"
        elif len(common) > 1:
            state = "open"
        elif missing or terminals < 2:
            state = "unknown"
        else:
            state = "connected"
        nets[name] = dict(net=name, terminals=terminals, points=len(pts), missing=missing,
                          components=common, status=state)
    pairs = []
    memberships = {name: set(info["components"]) for name, info in nets.items()}
    for pair in isolation:
        a, b = pair["a"], pair["b"]
        common = sorted(memberships[a] & memberships[b])
        state = "short" if common else "unknown" if incomplete or nets[a]["missing"] or nets[b]["missing"] else "isolated"
        pairs.append(dict(pair, components=common, status=state))
    return list(nets.values()), pairs


def observe(gds_path, request_path):
    import klayout.db as k
    require(k.__version__ == "0.30.14", "verified engine required: klayout 0.30.14")
    q, request_hash = read_request(request_path)
    file_hash, content_hash = gds_hashes(gds_path)
    require(content_hash == q["sha256"], "GDS content SHA-256 does not match request")
    observed, points, components = extract(k, gds_path, q)
    with gds_path.open("rb") as f:
        require(file_hash == digest(f), "GDS changed while observing geometry")
    absent = [d["name"] for d in observed if not d["shapes"]]
    nets, pairs = classify(points, q["isolation"], bool(absent))
    summary = dict(points=len(points), missing=sum(p["component"] is None for p in points),
                   nets=len(nets), connected=sum(n["status"] == "connected" for n in nets),
                   open=sum(n["status"] == "open" for n in nets),
                   unknown=sum(n["status"] == "unknown" for n in nets),
                   isolated=sum(p["status"] == "isolated" for p in pairs),
                   short=sum(p["status"] == "short" for p in pairs),
                   unchecked=sum(p["status"] == "unknown" for p in pairs), components=len(components))
    notes = ["仅观察选定顶层与声明的导体、过孔和坐标。未采样端子与未声明隔离对不在结论内。",
             "坐标及分量外框为整数 DBU。分量编号仅在本报告内有效，按首次命中排序。未使用文字或网络标签进行短接。",
             "观察范围内的导通不代表电流裕量、接触质量、工艺符合性或完整 LVS。"]
    if absent:
        notes.append("所选顶层无图形的层为 " + "、".join(absent) + "。除已观察到的短接外，结论保留为待核。")
    n = len(q["layers"])
    return dict(schema="pinplan-gds-probe/v1", source=q["source"], top=q["top"], dbu=q["dbu"],
                sha256=content_hash, fileSha256=file_hash, requestSha256=request_hash, engine="KLayout " + k.__version__,
                layers=observed[:n], vias=observed[n:], points=points, nets=nets, isolation=pairs,
                components=components, summary=summary, notes=notes)


def verdict(summary):
    if summary["short"]:
        return 2, "short"
    if summary["open"]:
        return 2, "open"
    if summary["unknown"] or summary["unchecked"]:
        return 3, "unknown"
    return 0, "complete"


def write_new(path, report):
    data = (json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
    require(len(data) <= MAX_REPORT, "report exceeds 32 MiB")
    with path.open("xb") as f:
        f.write(data)


def main(argv=None):
    class Parser(argparse.ArgumentParser):
        def error(self, msg):
            raise ValueError(msg)
    parser = Parser(description=__doc__, allow_abbrev=False)
    for key in ("gds", "request", "out"):
        parser.add_argument("--" + key, type=Path, required=True)
    try:
        args = parser.parse_args(argv)
        require(not args.out.exists() and not args.out.is_symlink(), "output already exists, choose another name")
        require(args.out.parent.is_dir(), "output parent directory does not exist")
        report = observe(args.gds, args.request)
        write_new(args.out, report)
        code, reason = verdict(report["summary"])
        print(reason, json.dumps(report["summary"], separators=(",", ":")))
        return code
    except Exception as e:
        print("gds_probe:", str(e)[:800], file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

