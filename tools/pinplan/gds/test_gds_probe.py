#!/usr/bin/env python3
"""Offline regression fixtures and example report checks. Requires klayout==0.30.14."""
from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
import gzip
import hashlib
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from demo_gds import fixture
import gds_probe as g

HERE = Path(__file__).resolve().parent


class ProbeTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        d = Path(self.temp.name)
        self.file, self.req, self.out = d / "input.gds", d / "request.json", d / "report.json"
        self.install("connected")

    def install(self, case):
        data, self.q = fixture(case)
        self.file.write_bytes(data)
        self.save_request()

    def save_request(self):
        self.req.write_bytes((json.dumps(self.q, indent=2) + "\n").encode())

    def observe(self):
        self.save_request()
        return g.observe(self.file, self.req)

    def cli(self):
        buf = StringIO()
        with redirect_stdout(buf), redirect_stderr(buf):
            rc = g.main(["--gds", str(self.file), "--request", str(self.req), "--out", str(self.out)])
        return rc, buf.getvalue()

    def test_two_instances_same_cell_identical_labels_do_not_short(self):
        r = self.observe()
        self.assertEqual([o["shapes"] for o in r["layers"] + r["vias"]], [2, 2, 2])
        self.assertEqual([p["component"] for p in r["points"]], [1, 1, 1, 2, 2, 2])
        self.assertEqual(r["components"], [
            dict(id=1, bbox=[950, 510, 1300, 610], points=3),
            dict(id=2, bbox=[2950, 510, 3300, 610], points=3)])
        self.assertEqual(r["nets"][0]["terminals"], 2)
        self.assertEqual(r["nets"][0]["points"], 3)
        self.assertEqual(r["isolation"][0]["status"], "isolated")
        self.assertEqual(g.verdict(r["summary"]), (0, "complete"))

    def test_displaced_cut_opens_each_net(self):
        self.install("open")
        r = self.observe()
        self.assertEqual(r["summary"]["open"], 2)
        self.assertEqual(r["summary"]["components"], 4)
        self.assertEqual(g.verdict(r["summary"]), (2, "open"))

    def test_real_bridge_shorts_otherwise_connected_nets(self):
        self.install("short")
        r = self.observe()
        self.assertEqual(r["summary"]["connected"], 2)
        self.assertEqual(r["summary"]["short"], 1)
        self.assertEqual(r["isolation"][0]["components"], [1])
        self.assertEqual(g.verdict(r["summary"]), (2, "short"))

    def test_short_has_priority_over_open_and_unknown(self):
        self.q["points"].extend([dict(id="C0", net="C", terminal="left", layer="L1", x=1265, y=560),
                                 dict(id="C1", net="C", terminal="right", layer="L1", x=3265, y=560),
                                 dict(id="C2", net="C", terminal="far", layer="L1", x=20, y=20)])
        self.q["isolation"].append(dict(a="A", b="C"))
        r = self.observe()
        self.assertEqual(r["summary"]["open"], 1)
        self.assertEqual(r["summary"]["short"], 1)
        self.assertEqual(r["summary"]["missing"], 1)
        self.assertEqual(g.verdict(r["summary"]), (2, "short"))
        self.q["vias"][0]["datatype"] = 9
        r = self.observe()
        self.assertEqual(r["summary"]["open"], 0)
        self.assertEqual(r["summary"]["unknown"], 3)
        self.assertEqual(g.verdict(r["summary"]), (2, "short"))

    def test_missing_via_is_unknown_not_open(self):
        self.install("missing")
        r = self.observe()
        self.assertEqual(r["vias"][0]["shapes"], 0)
        self.assertEqual(r["summary"]["unknown"], 2)
        self.assertEqual(r["summary"]["unchecked"], 1)
        self.assertEqual(r["summary"]["missing"], 0)
        self.assertEqual(g.verdict(r["summary"]), (3, "unknown"))

    def test_no_geometry_and_one_missed_probe(self):
        self.q["points"][0].update(x=12345, y=54321)
        r = self.observe()
        self.assertEqual(r["summary"]["missing"], 1)
        self.assertEqual(r["summary"]["unchecked"], 1)
        self.assertIsNone(r["points"][0]["component"])
        self.assertEqual(r["nets"][1]["status"], "connected")
        for item in self.q["layers"] + self.q["vias"]:
            item["layer"] += 200
        r = self.observe()
        self.assertEqual(r["summary"]["missing"], 6)
        self.assertEqual(r["summary"]["components"], 0)

    def test_one_terminal_with_multiple_coordinates_does_not_close_net(self):
        self.q["points"][2]["terminal"] = "bottom"
        r = self.observe()
        self.assertEqual(r["nets"][0]["status"], "unknown")
        self.assertEqual(r["nets"][0]["terminals"], 1)
        self.assertEqual(r["isolation"][0]["status"], "isolated")

    def test_each_endpoint_of_same_terminal_is_checked(self):
        self.q["points"][0].update(x=3260, y=552)
        r = self.observe()
        self.assertEqual(r["nets"][0]["status"], "open")
        self.assertEqual(r["isolation"][0]["status"], "short")

    def test_gzip_hash_is_distinct_from_unpacked_stream_and_bom_is_hashed(self):
        compressed = self.file.with_suffix(".gds.gz")
        compressed.write_bytes(gzip.compress(self.file.read_bytes(), mtime=0))
        self.req.write_bytes(b"\xef\xbb\xbf" + self.req.read_bytes())
        r = g.observe(compressed, self.req)
        self.assertEqual(r["sha256"], self.q["sha256"])
        self.assertEqual(r["fileSha256"], hashlib.sha256(compressed.read_bytes()).hexdigest())
        self.assertNotEqual(r["fileSha256"], r["sha256"])
        self.assertEqual(r["requestSha256"], hashlib.sha256(self.req.read_bytes()).hexdigest())

    def test_bad_top_wrong_dbu_changed_digest_and_wrong_format(self):
        original = deepcopy(self.q)
        for key, value in [("top", "LEAF"), ("top", "absent"), ("dbu", .01), ("sha256", "0"*64)]:
            self.q = {**original, key: value}
            self.save_request()
            self.assertEqual(self.cli()[0], 1)
            self.assertFalse(self.out.exists())
        self.file.write_bytes(b"not GDS")
        self.assertEqual(self.cli()[0], 1)
        self.assertFalse(self.out.exists())

    def test_exact_input_and_ranges(self):
        mutations = [
            lambda q:q.update(surprise=True), lambda q:q.update(source="bad\nline"),
            lambda q:q.update(sha256="ABC"), lambda q:q.update(dbu=True),
            lambda q:q["points"][0].update(id="=bad"), lambda q:q["points"][0].update(layer="V12"),
            lambda q:q["points"][0].update(x=.5), lambda q:q["points"][0].update(x=True),
            lambda q:q["points"][0].update(x=2**31), lambda q:q["points"][0].update(id="B0"),
            lambda q:q["points"].append({**q["points"][0],"id":"other"}),
            lambda q:q["layers"][1].update(layer=201), lambda q:q["layers"][1].update(name="L1"),
            lambda q:q["vias"][0].update(upper="L1"), lambda q:q["vias"][0].update(lower="absent"),
            lambda q:q["isolation"].append({"a":"B","b":"A"}),
            lambda q:q["isolation"][0].update(a="B"), lambda q:q["isolation"][0].update(a="C"),
            lambda q:q.update(points=[{}]*(g.MAX_POINTS+1)),
        ]
        for change in mutations:
            q = deepcopy(self.q)
            change(q)
            with self.assertRaises(ValueError):
                g.validate(q)
        for data in (b'{"dbu":1,"dbu":2}', b'{"value":NaN}', b"{broken", b"x"*(g.MAX_JSON+1)):
            self.req.write_bytes(data)
            with self.assertRaises(ValueError):
                g.read_request(self.req)

    def test_limits_before_extraction_and_no_partial_output(self):
        self.install("oversize")
        code, message = self.cli()
        self.assertEqual(code, 1)
        self.assertIn("limit", message)
        self.assertFalse(self.out.exists())
        self.install("connected")
        for name in ("MAX_SHAPES", "MAX_STREAM", "MAX_HITS", "MAX_REPORT"):
            with patch.object(g, name, 1):
                self.assertEqual(self.cli()[0], 1)
                self.assertFalse(self.out.exists())

    def test_cli_writes_new_files_only_even_for_failed_or_unknown_net(self):
        for case, code in (("connected",0),("short",2),("open",2),("missing",3)):
            self.install(case)
            self.out = self.out.with_name(case+".json")
            self.assertEqual(self.cli()[0], code)
            before = self.out.read_bytes()
            self.assertEqual(g.verdict(json.loads(before)["summary"])[0], code)
            self.assertEqual(self.cli()[0], 1)
            self.assertEqual(self.out.read_bytes(), before)
            with self.assertRaises(FileExistsError):
                g.write_new(self.out, {})

    def test_delivered_examples_are_consistent(self):
        for tag, expected in (("native", (3, 0, 3)), ("caravel-chip", (0, 4, 8)), ("caravel-full", (4, 0, 4))):
            folder = HERE / "examples"
            q, h = g.read_request(folder / (tag+".request.json"))
            r = json.loads((folder / (tag+".report.json")).read_bytes())
            self.assertEqual(h, r["requestSha256"])
            self.assertEqual(q["sha256"], r["sha256"])
            self.assertEqual(q["points"], [{k:v for k,v in p.items() if k != "component"} for p in r["points"]])
            nets, pairs = g.classify(r["points"], q["isolation"], False)
            self.assertEqual(nets, r["nets"])
            self.assertEqual(pairs, r["isolation"])
            self.assertEqual((r["summary"]["connected"], r["summary"]["open"], len(r["components"])), expected)
            self.assertEqual(sum(c["points"] for c in r["components"]), len(q["points"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)

