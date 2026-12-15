"""Uploader against the real salesmix-upload function code and SQL (tests/salesmix/harness.ts).
Run through tests/salesmix/run_salesmix.sh, which starts the harness and sets HARNESS."""
import hashlib, json, os, subprocess, threading, unittest, urllib.request
from datetime import date
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
import core, testpdf
import storeops_upload as su

H = os.environ.get("HARNESS")
URL = (H or "") + "/functions/v1/salesmix-upload"


def ctl(path, body=None):
    req = urllib.request.Request(H + path, data=json.dumps(body or {}).encode(), method="POST")
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def sql(q):
    return subprocess.run(["psql", "-h", "/tmp/pg", "-p", "5499", "-U", "postgres", "-d", os.environ.get("DB", "e2e"), "-Atc", q],
                          capture_output=True, text=True, check=True).stdout.strip()


@unittest.skipUnless(H, "needs the harness (tests/salesmix/run_salesmix.sh)")
class Upload(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name)
        self.key = ctl("/__device", {"name": "Test PC " + self._testMethodName})["token"]
        self.c = su.Client(URL, self.key, timeout=10)
        self.rec = su.Receipts(self.root)
        self.logs = []
        self.sleeps = []

    def send(self, site, day, data, **kw):
        return su.send(self.c, self.rec, site, day, data, core.filename(site, day), core.verify, self.logs.append,
                       sleep=self.sleeps.append, **kw)

    def rows(self, site, day):
        return sql(f"select status||':'||coalesce(review_of::text,'main') from sales_reports where business_unit='{site}' and business_date='{day}' order by received_at")

    def test_ping_lists_both_stores(self):
        p = self.c.ping()
        self.assertEqual(p["status"], "ok")
        self.assertEqual({s["business_unit"]: s["name"] for s in p["stores"]}, {"1053": "Kincardine", "1083": "Port Elgin"})

    def test_examples_each_go_to_own_store_once(self):
        d = date(2026, 12, 14)
        ex = Path(__file__).parent.parent / "examples"
        for site, fname in (("1053", "Kincardine_SalesMix_2026-12-14.pdf"), ("1083", "PortElgin_SalesMix_2026-12-14.pdf")):
            data = (ex / fname).read_bytes()
            r = self.send(site, d, data)
            self.assertEqual(r["status"], "stored")
            self.assertEqual(r["sha256"], hashlib.sha256(data).hexdigest())
            store = sql(f"select s.name from sales_reports r join stores s on s.id=r.store_id where r.id='{r['report_id']}'")
            self.assertEqual(store, testpdf.NAMES[site])
            again = su.Client(URL, self.key).upload(site, d, data, fname)    # a second, independent send
            self.assertEqual((again["status"], again["report_id"]), ("duplicate", r["report_id"]))
            self.assertEqual(sql(f"select count(*) from sales_reports where business_unit='{site}' and business_date='{d}'"), "1")
        files = json.loads(urllib.request.urlopen(H + "/__files").read())
        self.assertEqual(len([f for f in files if "/2026-12-14/" in f]), 2)

    def test_lost_reply_is_reconciled_not_sent_twice(self):
        d = date(2025, 3, 1)
        data = testpdf.make("1083", d)
        ctl("/__ctl", {"dropReplies": 1})
        r = self.send("1083", d, data)
        self.assertEqual(r["status"], "stored")
        self.assertTrue(any("reply was lost" in l for l in self.logs), self.logs)
        self.assertEqual(self.rows("1083", d), "stored:main")
        self.assertEqual(self.sleeps, [])

    def test_lost_reply_then_restart(self):
        d = date(2025, 3, 2)
        data = testpdf.make("1053", d)
        ctl("/__ctl", {"dropReplies": 1, "failReceipts": 1})   # reply lost, and the follow-up check fails too
        with self.assertRaises(su.Unknown):
            self.send("1053", d, data, tries=1)
        self.assertFalse(su.Receipts(self.root).has("1053", d))   # never assumed sent
        # Next start: ask StoreOps first. It has the file, so nothing is sent again.
        rec2 = su.Receipts(self.root)
        self.assertEqual(su.reconcile(self.c, rec2, d, d, self.logs.append), 1)
        self.assertTrue(su.Receipts(self.root).has("1053", d))
        self.assertEqual(self.rows("1053", d), "stored:main")
        self.assertEqual(sql(f"select receive_count from sales_reports where business_unit='1053' and business_date='{d}'"), "1")

    def test_reconcile_a_start_date_years_back(self):
        # A whole-year (or older) start date: StoreOps answers 400 days per question, so the PC asks a year at a time.
        old, new = date(2024, 2, 3), date(2025, 11, 20)
        for d in (old, new):
            self.send("1083", d, testpdf.make("1083", d))
        Path(self.root, "fresh").mkdir()
        rec2 = su.Receipts(Path(self.root, "fresh"))
        self.assertGreaterEqual(su.reconcile(self.c, rec2, date(2024, 1, 1), date(2026, 12, 1), self.logs.append), 2)   # other tests add days too
        self.assertTrue(rec2.has("1083", old) and rec2.has("1083", new))

    def test_new_copy_same_day_goes_to_review(self):
        d = date(2025, 3, 3)
        first = self.send("1053", d, testpdf.make("1053", d))
        other = su.Receipts(self.root / "other")
        (self.root / "other").mkdir()
        second = su.send(self.c, other, "1053", d, testpdf.make("1053", d, extra=" rerun"), "x.pdf", core.verify, self.logs.append)
        self.assertEqual(second["status"], "review")
        self.assertNotEqual(second["report_id"], first["report_id"])
        self.assertEqual(sql(f"select review_of from sales_reports where id='{second['report_id']}'"), first["report_id"])
        self.assertTrue(any("different copy" in l for l in self.logs))
        self.assertEqual(sql(f"select count(*) from notifications where notification_type='salesmix' and body like '%{d.strftime('%b %d')}%'"), "1")

    def test_swapped_label_rejected_by_server(self):
        d = date(2025, 3, 4)
        kin = testpdf.make("1053", d)
        with self.assertRaises(ValueError):          # the PC refuses first
            self.send("1083", d, kin)
        with self.assertRaises(su.Stop) as e:         # and StoreOps refuses too, even if sent directly
            self.c.upload("1083", d, kin, "swapped.pdf")
        self.assertIn("1053", str(e.exception))
        with self.assertRaises(su.Stop):
            self.c.upload("1053", date(2025, 3, 5), kin, "wrong-date.pdf")
        self.assertEqual(self.rows("1083", d), "")
        self.assertIn("not 2025-03-05", sql("select last_error from salesmix_devices where name='Test PC test_swapped_label_rejected_by_server'"))

    def test_truncated_and_bad_hash_rejected(self):
        d = date(2025, 3, 6)
        data = testpdf.make("1053", d)
        with self.assertRaises(su.Stop):
            self.c.upload("1053", d, data[:-40], "cut.pdf")
        body, ctype = su._multipart({"report_type": "sales_mix", "business_unit": "1053", "business_date": str(d), "sha256": "0" * 64}, "x.pdf", data)
        code, out, _ = self.c._call("upload", body, ctype)
        self.assertEqual((code, out["status"]), (400, "invalid"))
        self.assertEqual(self.rows("1053", d), "")

    def test_bad_revoked_and_unknown(self):
        with self.assertRaises(su.Blocked):
            su.Client(URL, "smx_" + "0" * 64).ping()
        sql(f"update salesmix_devices set revoked_at=now() where token_hash=encode(sha256('{self.key}'::bytea),'hex')")
        with self.assertRaises(su.Blocked):
            self.c.ping()
        k2 = ctl("/__device", {"name": "PC2"})["token"]
        with self.assertRaises(su.Blocked):
            su.Client(URL, k2).upload("9999", date(2025, 3, 7), testpdf.make("9999", date(2025, 3, 7)), "x.pdf")
        with self.assertRaises(su.Blocked):
            su.Client("http://example.com/x", k2)

    def test_storage_failure_retries_with_retry_after(self):
        d = date(2025, 3, 8)
        ctl("/__ctl", {"failUploads": 2})
        r = self.send("1083", d, testpdf.make("1083", d))
        self.assertEqual(r["status"], "stored")
        self.assertEqual(self.sleeps, [60, 60])   # the server's Retry-After, not a guess
        self.assertEqual(self.rows("1083", d), "stored:main")

    def test_gives_up_after_tries_and_keeps_queue(self):
        d = date(2025, 3, 9)
        ctl("/__ctl", {"failUploads": 3})
        with self.assertRaises(su.Temporary):
            self.send("1053", d, testpdf.make("1053", d))
        self.assertFalse(self.rec.has("1053", d))
        self.assertEqual(su.Receipts(self.root).last_error("1053", d)["stop"], False)
        self.assertEqual(su.pending(su.Receipts(self.root), ("1053",), d, d), [(d, "1053")])

    def test_cross_store_read_blocked(self):
        # Staff of either store can't see received reports or open the files; the owner can.
        staff = sql("select id from profiles where role='employee' limit 1")
        owner = sql("select id from profiles where role='owner' limit 1")
        q = "set role authenticated; select set_config('request.jwt.claim.sub','{}',false); select count(*) from sales_reports; select count(*) from storage.objects where bucket_id='storeops-salesmix'; select count(*) from salesmix_devices;"
        self.send("1053", date(2025, 3, 10), testpdf.make("1053", date(2025, 3, 10)))
        sql("insert into storage.objects(bucket_id,name) values ('storeops-salesmix','x/test.pdf') on conflict do nothing")
        self.assertEqual(sql(q.format(staff)).split("\n")[-3:], ["0", "0", "0"])
        self.assertNotIn("0", sql(q.format(owner)).split("\n")[-3:])
        # and no signed-in user can call the device functions directly
        with self.assertRaises(subprocess.CalledProcessError):
            sql(f"set role authenticated; select storeops_salesmix_ping('x')")

    def test_redirect_refused(self):
        class R(BaseHTTPRequestHandler):
            def do_POST(self):
                self.send_response(307); self.send_header("Location", "http://127.0.0.1:9/evil"); self.end_headers()
            def log_message(self, *a): pass
        srv = HTTPServer(("127.0.0.1", 0), R)
        threading.Thread(target=srv.handle_request, daemon=True).start()
        with self.assertRaises(su.Blocked):
            su.Client("http://127.0.0.1:%d/x" % srv.server_port, self.key).ping()
        srv.server_close()


if __name__ == "__main__":
    unittest.main()
