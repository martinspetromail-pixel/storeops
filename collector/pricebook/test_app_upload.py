"""app.py batch with Windows parts and Edge replaced by stand-ins, uploading to the harness.
Run through tests/salesmix/run_salesmix.sh (sets HARNESS)."""
import json, os, sys, types, unittest, urllib.request
from datetime import date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import core, testpdf

H = os.environ.get("HARNESS")
URL = (H or "") + "/functions/v1/salesmix-upload"


class FakeEdge:
    """portal.collect stand-in: returns a synthetic report, or raises for the stores listed in `fail`."""
    def __init__(self):
        self.calls, self.fail = [], {}

    def collect(self, site, day, session, log):
        self.calls.append((site, day))
        if site in self.fail:
            raise self.fail[site]
        return testpdf.make(site, day)


edge = FakeEdge()
if H:
    # Only with the test harness, and never against the real reports folder or Windows settings.
    _tmp = TemporaryDirectory()
    os.environ["LOCALAPPDATA"] = _tmp.name
    sys.modules["win32crypt"] = types.SimpleNamespace(CryptProtectData=lambda d, *a: d, CryptUnprotectData=lambda b, *a: (None, b))
    sys.modules["msvcrt"] = types.SimpleNamespace(locking=lambda *a: None, LK_NBLCK=0, kbhit=lambda: False, getwch=lambda: "")
    sys.modules["winreg"] = types.SimpleNamespace()
    if not hasattr(os, "add_dll_directory"):
        os.add_dll_directory = lambda p: None
    sys.modules["portal"] = types.SimpleNamespace(collect=edge.collect)
    import app  # noqa: E402  (after the stand-ins)
import storeops_upload as su  # noqa: E402


def ctl(path, body=None):
    with urllib.request.urlopen(urllib.request.Request(H + path, data=json.dumps(body or {}).encode(), method="POST")) as r:
        return json.loads(r.read())


@unittest.skipUnless(H, "needs the harness (tests/salesmix/run_salesmix.sh)")
class Batch(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        app.root = Path(t.name)
        app.vault = app.root / "settings.bin"
        edge.calls.clear(); edge.fail.clear()
        self.key = ctl("/__device", {"name": "App " + self._testMethodName})["token"]

    def cfg(self, first, now, url=URL):
        app.now = lambda: datetime(*now, tzinfo=core.TZ)
        cfg = {"downloads": str(app.root), "password": "x", "member": "x", "tested": True, "storeops_url": url,
               "storeops_key": self.key, "first": first, "active": True}
        app.save(cfg)
        return cfg

    def cache(self, site, day):
        (app.root / str(day)).mkdir(exist_ok=True)
        (app.root / str(day) / core.filename(site, day)).write_bytes(testpdf.make(site, day))

    def done(self, site, day):
        return su.Receipts(app.root).has(site, day)

    def test_saved_pdfs_go_first_without_edge(self):
        cfg = self.cfg("2025-04-01", (2025, 4, 3, 13, 5))
        for d in (date(2025, 4, 1), date(2025, 4, 2)):
            for s in core.STORES: self.cache(s, d)
        self.assertEqual(app.batch(cfg), "done")
        self.assertEqual(edge.calls, [])
        self.assertTrue(all(self.done(s, d) for s in core.STORES for d in (date(2025, 4, 1), date(2025, 4, 2))))
        self.assertEqual(app.batch(cfg), "done")      # nothing left, nothing sent twice

    def test_one_store_fails_other_kept_then_recovers(self):
        cfg = self.cfg("2025-05-01", (2025, 5, 2, 13, 0))
        d = date(2025, 5, 1)
        edge.fail["1053"] = RuntimeError("Edge window closed")
        self.assertEqual(app.batch(cfg), "paused")
        self.assertTrue(self.done("1083", d))           # Port Elgin uploaded as soon as it was saved
        self.assertFalse(self.done("1053", d))
        edge.fail.clear(); edge.calls.clear()
        self.assertEqual(app.batch(cfg), "done")         # after a restart / R
        self.assertEqual(edge.calls, [("1053", d)])      # Port Elgin isn't collected again
        self.assertTrue(self.done("1053", d))

    def test_storeops_offline_keeps_everything_queued(self):
        cfg = self.cfg("2025-06-01", (2025, 6, 2, 14, 0), url="http://127.0.0.1:9/functions/v1/salesmix-upload")
        self.cache("1083", date(2025, 6, 1))
        self.assertEqual(app.batch(cfg), "later")
        self.assertEqual(edge.calls, [])
        self.assertFalse(self.done("1083", date(2025, 6, 1)))
        self.assertTrue((app.root / "2025-06-01" / core.filename("1083", date(2025, 6, 1))).exists())
        cfg = self.cfg("2025-06-01", (2025, 6, 2, 14, 0))   # back online
        self.assertEqual(app.batch(cfg), "done")
        self.assertTrue(all(self.done(s, date(2025, 6, 1)) for s in core.STORES))
        self.assertEqual(edge.calls, [("1053", date(2025, 6, 1))])

    def test_locked_desktop_still_sends_saved_pdfs(self):
        cfg = self.cfg("2025-07-01", (2025, 7, 3, 13, 30))
        for s in core.STORES: self.cache(s, date(2025, 7, 1))
        edge.fail["1083"] = edge.fail["1053"] = RuntimeError("desktop locked")
        self.assertEqual(app.batch(cfg), "paused")
        self.assertTrue(all(self.done(s, date(2025, 7, 1)) for s in core.STORES))
        self.assertFalse(self.done("1083", date(2025, 7, 2)))

    def test_bad_key_stops_everything(self):
        cfg = self.cfg("2025-08-01", (2025, 8, 2, 13, 0))
        cfg["storeops_key"] = "smx_" + "1" * 64
        app.save(cfg)
        self.cache("1083", date(2025, 8, 1))
        with self.assertRaises(su.Blocked):
            app.batch(cfg)
        self.assertEqual(edge.calls, [])
        self.assertIsNone(su.Receipts(app.root).last_error("1083", date(2025, 8, 1)))   # not blamed on the file

    def test_check_uploads_nothing(self):
        cfg = self.cfg("2025-09-01", (2025, 9, 2, 13, 0))
        self.cache("1053", date(2025, 9, 1))
        app.diagnose(date(2025, 9, 1))
        log = (app.root / "activity.txt").read_text()
        self.assertIn("Business unit 1053 -> StoreOps store 'Kincardine'", log)
        self.assertIn("Business unit 1083 -> StoreOps store 'Port Elgin'", log)
        self.assertIn("Kincardine 2025-09-01 | StoreOps does not have it yet", log)
        self.assertIn("Check complete. Nothing uploaded.", log)
        self.assertFalse(self.done("1053", date(2025, 9, 1)))


if __name__ == "__main__":
    unittest.main()
