"""Independent rectangle fixtures, not a PDK or OA library."""
from contextlib import redirect_stderr, redirect_stdout
import gzip
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
import klayout.db as db
from read_stream import read_stream, main

# Fixed transform constants and hand-computed, untranslated expected boxes.
CASES = (
    (db.Trans.R0, 'R0', [-30, 20, 70, 50]),
    (db.Trans.R90, 'R90', [-50, -30, -20, 70]),
    (db.Trans.R180, 'R180', [-70, -50, 30, -20]),
    (db.Trans.R270, 'R270', [20, -70, 50, 30]),
    (db.Trans.M0, 'MX', [-30, -50, 70, -20]),
    (db.Trans.M45, 'MXR90', [20, -30, 50, 70]),
    (db.Trans.M90, 'MY', [-70, 20, 30, 50]),
    (db.Trans.M135, 'MYR90', [-50, -70, -20, 30]),
)


def make_fixture(path, mode='ok'):
    layout = db.Layout()
    layout.dbu = 0.0005
    master = layout.create_cell('RECT')
    root = layout.create_cell('RING')
    li = layout.layer(11, 0)
    if mode != 'empty':
        master.shapes(li).insert(db.Box(-30, 20, 70, 50))
    root.shapes(li).insert(db.Box(-100, -100, 100, 100))
    if mode == 'array':
        root.insert(db.CellInstArray(master.cell_index(), db.Trans(), db.Vector(600, 0),
                                     db.Vector(0, 500), 3, 2))
    elif mode in ('angle', 'zoom'):
        t = db.ICplxTrans(2 if mode == 'zoom' else 1, 45 if mode == 'angle' else 0, False, 0, 0)
        root.insert(db.CellInstArray(master.cell_index(), t))
    elif mode != 'flat':
        for i, (rot, _, _) in enumerate(CASES):
            t = db.Trans(i*500-300, -250) * rot
            inst = root.insert(db.CellInstArray(master.cell_index(), t))
            if mode != 'partial' or i != 0:
                inst.set_property(61, 'DUP' if mode == 'duplicate' else 'PAD'+str(i))
            if path.suffix == '.oas':
                inst.set_property('S_NAME', 'ALT'+str(i))
    layout.write(str(path))


class StreamTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.gds = self.root / 'layout.gds'
        self.oas = self.root / 'layout.oas'

    def test_both_formats_all_eight(self):
        for file, fmt in ((self.gds,'GDS2'), (self.oas,'OASIS')):
            make_fixture(file)
            data = read_stream(file, 'RING', '61')
            self.assertEqual((data['format'], data['topShapes'], data['dbuUm']), (fmt,1,0.0005))
            self.assertIs(data['approved'], False)
            self.assertIs(data['nativeVerified'], False)
            self.assertEqual(len(data['rows']), 8)
            for i, (_, orient, extents) in enumerate(CASES):
                x, y = 500*i-300, -250
                self.assertEqual(data['rows'][i], dict(master='RECT', pad='PAD'+str(i),
                    orient=orient, origin=[x,y], masterBox=[-30,20,70,50],
                    box=[a+b for a,b in zip(extents, [x,y,x,y])]))
            self.assertTrue(all(t['pad'] is None for t in read_stream(file,'RING')['rows']))
        self.assertEqual(read_stream(self.oas,'RING','S_NAME')['rows'][0]['pad'],'ALT0')

    def test_gzip_and_partial_names(self):
        make_fixture(self.gds, 'partial')
        b = gzip.compress(self.gds.read_bytes(), mtime=0)
        packed = self.root / 'x.gz'
        packed.write_bytes(b)
        data = read_stream(packed, 'RING', 61)
        self.assertEqual(data['sourceSha256'], hashlib.sha256(b).hexdigest())
        self.assertEqual(sum(r['pad'] is None for r in data['rows']), 1)
        self.assertEqual(data['rows'], read_stream(self.gds, 'RING', 61)['rows'])

    def test_invalid_or_non_root(self):
        make_fixture(self.gds)
        for name in ['no_such_top', 'RECT']:
            with self.assertRaises(ValueError):
                read_stream(self.gds,name)
        with self.assertRaises(ValueError):
            read_stream(self.gds,'RING','S_NAME')
        self.gds.write_bytes(b'Not a stream file')
        with self.assertRaises(ValueError):
            read_stream(self.gds,'RING')

    def test_reject_ambiguous_instances(self):
        for mode in ('angle','zoom','duplicate','array','empty','flat'):
            with self.subTest(mode=mode):
                make_fixture(self.gds,mode)
                with self.assertRaises(ValueError):
                    read_stream(self.gds, 'RING', 61)

    def test_cli_fresh_file_only(self):
        make_fixture(self.gds)
        dst = self.root/'结果 1.json'
        args = [str(self.gds),'--top','RING','--out',str(dst),'--name-property','61']
        with redirect_stderr(io.StringIO()), redirect_stdout(io.StringIO()):
            self.assertEqual(main(args), 0)
            original = dst.read_bytes()
            self.assertEqual(json.loads(original)['nameProperty'], 61)
            self.assertEqual(main(args), 1)
            self.assertEqual(original, dst.read_bytes())


if __name__ == '__main__':
    unittest.main()
