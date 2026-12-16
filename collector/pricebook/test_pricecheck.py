"""Tests for pricecheck.py (weekly price check). Synthetic pages only; no network. Run: python3 -m unittest test_pricecheck"""
import json, unittest
import pricecheck as pc

ITEM = {"id": "a", "source": "foodbasics", "url": "https://www.foodbasics.ca/p/excel-60", "name_seen": "Excel Peppermint 60 pc", "gtin_seen": "062020000132", "units": 1}


def ld(obj):
    return '<html><head><script type="application/ld+json">%s</script></head><body>x</body></html>' % json.dumps(obj)


class Extract(unittest.TestCase):
    def test_jsonld_regular(self):
        r = pc.extract(ld({"@type": "Product", "name": "Excel Peppermint Gum 60 pc", "gtin13": "0062020000132",
                           "offers": {"@type": "Offer", "price": "2.47", "availability": "https://schema.org/InStock"}}), ITEM)
        self.assertEqual((r["status"], r["regular_price"], r["in_stock"]), ("ok", 2.47, "yes"))
        self.assertNotIn("sale_price", r)

    def test_jsonld_sale_with_list_price_and_end(self):
        r = pc.extract(ld({"@context": "https://schema.org", "@graph": [{"@type": ["Product"], "name": "Excel 60 pc",
                           "offers": [{"@type": "Offer", "price": 1.97, "priceValidUntil": "2026-12-24",
                                       "priceSpecification": [{"@type": "UnitPriceSpecification", "priceType": "https://schema.org/StrikethroughPrice", "price": 2.97}],
                                       "availability": "OutOfStock"}]}]}), ITEM)
        self.assertEqual((r["status"], r["regular_price"], r["sale_price"], r["sale_ends"], r["in_stock"]), ("ok", 2.97, 1.97, "2026-12-24", "no"))

    def test_meta_tags(self):
        page = '<meta property="og:title" content="Excel Peppermint 60"><meta property="product:price:amount" content="$2,49"><meta property="product:availability" content="in stock">'
        r = pc.extract(page, ITEM)
        self.assertEqual((r["status"], r["regular_price"], r["in_stock"]), ("ok", 2.49, "yes"))

    def test_upc_changed(self):
        r = pc.extract(ld({"@type": "Product", "name": "Excel Spearmint 60", "gtin13": "0062020000149", "offers": {"price": "2.47"}}), ITEM)
        self.assertEqual(r["status"], "changed")
        self.assertIn("62020000149", r["evidence"])

    def test_size_changed(self):
        r = pc.extract(ld({"@type": "Product", "name": "Excel Peppermint 12 pc", "offers": {"price": "1.27"}}), {**ITEM, "gtin_seen": None})
        self.assertEqual(r["status"], "changed")

    def test_same_upc_leading_zeros(self):
        self.assertTrue(pc._same_gtin("0062020000132", "062020000132"))
        self.assertTrue(pc._same_gtin("00062020000132", "62020000132"))

    def test_js_only_page(self):
        r = pc.extract('<html><body><div id="root"></div><script src="app.js"></script></body></html>', ITEM)
        self.assertEqual(r["status"], "error")
        self.assertIn("by hand", r["evidence"])

    def test_robot_page(self):
        r = pc.extract('<html><title>Robot or human?</title><div>Press & Hold to confirm you are a human (and not a bot).</div><div id="px-captcha"></div></html>', ITEM)
        self.assertEqual(r["status"], "blocked")

    def test_prices(self):
        self.assertEqual(pc._num("$1,299.99"), 1299.99)
        self.assertEqual(pc._num("2,47 $"), 2.47)
        self.assertEqual(pc._num(3), 3.0)
        self.assertIsNone(pc._num("free"))
        self.assertIsNone(pc._num(0))


class FakeFetcher:
    def __init__(self, pages, robots_ok=True):
        self.pages, self.robots_ok, self.opened = pages, robots_ok, []

    def allowed(self, url):
        return self.robots_ok if not callable(self.robots_ok) else self.robots_ok(url)

    def get(self, url):
        self.opened.append(url)
        return self.pages[url]


class CheckAll(unittest.TestCase):
    def test_store_by_store_slow_and_stops_at_block(self):
        good = ld({"@type": "Product", "name": "Reflex 3.78 L", "offers": {"price": "2.40"}})
        items = [{"id": "1", "source": "walmart", "url": "https://www.walmart.ca/ip/1", "name_seen": "x"},
                 {"id": "2", "source": "walmart", "url": "https://www.walmart.ca/ip/2", "name_seen": "x"},
                 {"id": "3", "source": "nofrills", "url": "https://www.nofrills.ca/p/3", "name_seen": "Reflex 3.78 L"},
                 {"id": "4", "source": "nofrills", "url": "https://www.nofrills.ca/p/4", "name_seen": "Reflex 3.78 L"}]
        f = FakeFetcher({"https://www.walmart.ca/ip/1": (403, ""), "https://www.walmart.ca/ip/2": (200, good),
                         "https://www.nofrills.ca/p/3": (200, good), "https://www.nofrills.ca/p/4": (404, "")})
        waits = []
        out = pc.check_all(items, f, sleep=waits.append, log=lambda s: None)
        by = {r["id"]: r for r in out}
        self.assertEqual(by["1"]["status"], "blocked")
        self.assertNotIn("2", by, "the rest of a blocked store is skipped")
        self.assertNotIn("https://www.walmart.ca/ip/2", f.opened)
        self.assertEqual((by["3"]["status"], by["3"]["regular_price"]), ("ok", 2.4))
        self.assertEqual(by["4"]["status"], "not_found")
        self.assertTrue(all(20 <= w <= 40 for w in waits) and len(waits) == 2, waits)

    def test_robots_txt_disallow(self):
        f = FakeFetcher({}, robots_ok=False)
        out = pc.check_all([ITEM], f, sleep=lambda s: None, log=lambda s: None)
        self.assertEqual(out[0]["status"], "blocked")
        self.assertIn("robots.txt", out[0]["evidence"])
        self.assertEqual(f.opened, [])

    def test_run_reports_once(self):
        class C:
            def __init__(s): s.sent = None
            def due(s, limit): return {"status": "ok", "run_id": "r1", "items": [ITEM]}
            def report(s, run_id, results, note): s.sent = (run_id, results, note); return {"status": "ok", "ok": 1, "failed": 0, "blocked": 0}
        c = C()
        f = FakeFetcher({ITEM["url"]: (200, ld({"@type": "Product", "name": "Excel Peppermint 60", "offers": {"price": "2.47"}}))})
        pc.run(c, f, sleep=lambda s: None, log=lambda s: None)
        self.assertEqual(c.sent[0], "r1")
        self.assertEqual(c.sent[1][0]["regular_price"], 2.47)

    def test_nothing_due(self):
        class C:
            def due(s, limit): return {"status": "ok", "run_id": None, "items": []}
            def report(s, *a): raise AssertionError("no report when nothing is due")
        self.assertEqual(pc.run(C(), FakeFetcher({}), log=lambda s: None)["ok"], 0)


if __name__ == "__main__":
    unittest.main()
