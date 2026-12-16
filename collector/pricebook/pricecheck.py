"""Weekly price check (StoreOps v68, Price compare): read the current price from each product page the owner linked.

Runs on the work PC, once a week. Pure Python (standard library only), tested anywhere.
- Asks StoreOps (price-check function, same device key as the Sales Mix upload) which checked links are due.
- Opens only those saved links. Never searches by name and never picks a "similar" product: if the page is gone (404)
  or shows another product (different UPC, or a different size than the owner saw), it reports that and StoreOps
  marks the link broken for the owner.
- Slow and polite: one page at a time, 20-40 seconds apart, honest User-Agent, robots.txt respected.
- If a site refuses (403/429, a robot check, robots.txt disallows), that store is reported as blocked and the rest of
  its pages are skipped. No captcha solving, no disguising the traffic, no proxies.
- Prices it can read: schema.org JSON-LD Product/Offer, or product price meta tags. Pages that only fill in the price
  with JavaScript give "no price on the page" (error) and the owner adds those prices from flyers/receipts instead.
"""
import html as _html, json, random, re, time, urllib.error, urllib.parse, urllib.request, urllib.robotparser
from datetime import date

DEFAULT_URL = "https://fldiqxjbjbikoahwbwox.supabase.co/functions/v1/price-check"
USER_AGENT = "StoreOpsPriceCheck/1.0 (weekly check of a few product pages for a store owner's own purchasing)"
BLOCK_WORDS = re.compile(r"(captcha|are you a robot|verify you are (a )?human|access denied|request blocked|unusual traffic|bot detection|px-captcha|press (and|&) hold)", re.I)


def _num(v):
    """'$2.47', '2,47', 2.47, '1,299.99' -> float (2 decimals); None if not a sensible price."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        x = float(v)
    else:
        t = str(v).replace("$", "").replace("\xa0", "").replace(" ", "")
        if re.fullmatch(r"\d{1,3}(,\d{3})+(\.\d+)?", t):
            t = t.replace(",", "")
        m = re.search(r"\d+(\.\d+)?", t.replace(",", "."))
        if not m:
            return None
        x = float(m.group(0))
    return round(x, 2) if 0 < x < 10000 else None


def _walk(o):
    if isinstance(o, dict):
        yield o
        for v in o.values():
            yield from _walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from _walk(v)


def _types(o):
    t = o.get("@type")
    return {str(x).lower() for x in (t if isinstance(t, list) else [t])}


def jsonld_products(page):
    out = []
    for m in re.finditer(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", page, re.S | re.I):
        try:
            data = json.loads(_html.unescape(m.group(1).strip()))
        except Exception:
            continue
        out += [o for o in _walk(data) if "product" in _types(o)]
    return out


def _meta(page, *names):
    for n in names:
        m = re.search(r"<meta[^>]+(?:property|name|itemprop)=[\"']%s[\"'][^>]*content=[\"']([^\"']+)" % re.escape(n), page, re.I) or \
            re.search(r"<meta[^>]+content=[\"']([^\"']+)[\"'][^>]*(?:property|name|itemprop)=[\"']%s[\"']" % re.escape(n), page, re.I)
        if m:
            return _html.unescape(m.group(1))
    return None


def _stock(v):
    v = str(v or "").lower()
    if "outofstock" in v.replace(" ", "") or "soldout" in v.replace(" ", ""):
        return "no"
    if "instock" in v.replace(" ", "") or "limitedavailability" in v.replace(" ", ""):
        return "yes"
    return "unknown"


def _digits(s):
    return re.sub(r"\D", "", str(s or ""))


def _same_gtin(a, b):
    a, b = _digits(a).lstrip("0"), _digits(b).lstrip("0")
    if not a or not b:
        return True
    # UPC-A vs EAN-13 vs GTIN-14 differ by leading zeros; compare without the check digit too
    return a == b or a[:-1] == b[:-1] or a.endswith(b[:-1]) or b.endswith(a[:-1])


def _sizes(s):
    """Numbers that describe size/count in a product name: 60, 3.78, 473 (ignores lone single digits)."""
    return {n.rstrip("0").rstrip(".") if "." in n else n for n in re.findall(r"\d+(?:\.\d+)?", str(s or "")) if len(n) > 1 or "." in n}


def extract(page, item):
    """Read one product page. Returns a result dict for StoreOps (without 'id')."""
    prods = jsonld_products(page)
    name = gtin = None
    reg = sale = None
    stock = "unknown"
    ends = None
    for p in prods:
        name = name or p.get("name")
        gtin = gtin or p.get("gtin13") or p.get("gtin12") or p.get("gtin14") or p.get("gtin") or p.get("upc")
        offs = [o for o in _walk(p.get("offers")) if any(k in o for k in ("price", "lowPrice", "priceSpecification"))]
        for oo in offs[:1]:
            price = _num(oo.get("price") if oo.get("price") is not None else oo.get("lowPrice"))
            spec = oo.get("priceSpecification")
            for sp in (spec if isinstance(spec, list) else [spec] if isinstance(spec, dict) else []):
                kind = str(sp.get("priceType", "")).lower()
                if "strikethrough" in kind or "listprice" in kind:
                    reg = _num(sp.get("price"))
                elif price is None:
                    price = _num(sp.get("price"))
            if price is not None:
                if reg is not None and price < reg:
                    sale = price
                elif reg is None:
                    reg = price
                stock = _stock(oo.get("availability"))
                vu = str(oo.get("priceValidUntil") or "")
                if re.match(r"\d{4}-\d{2}-\d{2}$", vu[:10]):
                    ends = vu[:10]
        if reg is not None or sale is not None:
            break
    if reg is None and sale is None:
        reg = _num(_meta(page, "product:price:amount", "og:price:amount", "price"))
        stock = _stock(_meta(page, "product:availability", "og:availability", "availability")) if stock == "unknown" else stock
        name = name or _meta(page, "og:title")
    # a deal end date far in the future is the site's default, not a sale
    if ends and (sale is None or ends > str(date.today().replace(year=date.today().year + 1))):
        ends = None
    if gtin and item.get("gtin_seen") and not _same_gtin(gtin, item["gtin_seen"]):
        return {"status": "changed", "evidence": "Page now shows UPC %s (you checked %s)" % (_digits(gtin), item["gtin_seen"])}
    seen = _sizes(item.get("name_seen"))
    now = _sizes(name)
    if name and seen and now and not (seen & now):
        return {"status": "changed", "evidence": "Page now shows \"%s\" (you checked \"%s\")" % (str(name)[:120], item.get("name_seen"))}
    if reg is None and sale is None:
        if BLOCK_WORDS.search(page[:20000]):
            return {"status": "blocked", "evidence": "The site showed a robot check instead of the product page"}
        return {"status": "error", "evidence": "No price on the page (it may be filled in by JavaScript); add this price by hand"}
    ev = "Read %s%s from the product page" % ("$%.2f" % (sale if sale is not None else reg), " (sale, regular $%.2f)" % reg if sale is not None and reg is not None else "")
    out = {"status": "ok", "regular_price": reg, "in_stock": stock, "evidence": ev + (" · " + str(name)[:80] if name else "")}
    if sale is not None:
        out["sale_price"] = sale
        if ends:
            out["sale_ends"] = ends
    return out


class PriceClient:
    """StoreOps price-check function, same device key and HTTPS rules as the Sales Mix upload client."""

    def __init__(self, upload_url, key):
        import storeops_upload as su
        self.c = su.Client(upload_url.replace("salesmix-upload", "price-check"), key)

    def due(self, limit=200):
        return self.c._result(*self.c._call("due", json.dumps({"limit": limit}).encode(), "application/json"))

    def report(self, run_id, results, note=None):
        body = json.dumps({"run_id": run_id, "results": results, "note": note}).encode()
        return self.c._result(*self.c._call("report", body, "application/json"))


class Fetcher:
    """One page at a time with an honest User-Agent; robots.txt respected per site."""

    def __init__(self, timeout=30):
        self.timeout = timeout
        self.robots = {}

    def allowed(self, url):
        u = urllib.parse.urlparse(url)
        base = "%s://%s" % (u.scheme, u.netloc)
        if base not in self.robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    rp.parse(r.read().decode("utf8", "replace").splitlines())
            except urllib.error.HTTPError as e:
                rp.parse([] if e.code in (404, 410) else ["User-agent: *", "Disallow: /"])
            except Exception:
                rp.parse(["User-agent: *", "Disallow: /"])   # can't read robots.txt: don't check that site this run
            self.robots[base] = rp
        return self.robots[base].can_fetch(USER_AGENT, url)

    def get(self, url):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html", "Accept-Language": "en-CA"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return r.status, r.read(3_000_000).decode("utf8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, ""


def check_all(items, fetcher, sleep=time.sleep, pause=(20, 40), log=print):
    """Check due items, store by store. Returns result dicts for StoreOps."""
    out, blocked = [], {}
    for n, it in enumerate(sorted(items, key=lambda i: (i.get("source", ""), i.get("url", "")))):
        src = it.get("source", "")
        if src in blocked:
            continue
        url = it.get("url") or ""
        if not url.startswith("https://"):
            out.append({"id": it["id"], "status": "error", "evidence": "Link is not https"})
            continue
        if not fetcher.allowed(url):
            blocked[src] = True
            out.append({"id": it["id"], "status": "blocked", "evidence": "The site's robots.txt asks automated tools not to open these pages"})
            log("%s: robots.txt does not allow automated checks; skipping this store" % src)
            continue
        if n:
            sleep(random.uniform(*pause))
        try:
            code, page = fetcher.get(url)
        except Exception as e:
            out.append({"id": it["id"], "status": "error", "evidence": "Could not open the page (%s)" % type(e).__name__})
            continue
        if code in (404, 410):
            r = {"status": "not_found", "evidence": "The product page is gone (HTTP %d)" % code}
        elif code in (401, 403, 429, 503):
            r = {"status": "blocked", "evidence": "The site refused the check (HTTP %d)" % code}
        elif code != 200:
            r = {"status": "error", "evidence": "HTTP %d" % code}
        else:
            r = extract(page, it)
        r["id"] = it["id"]
        out.append(r)
        log("%s %s: %s" % (src, url[-60:], r["status"]))
        if r["status"] == "blocked":
            blocked[src] = True
            log("%s blocked the check; the rest of its pages are skipped this week" % src)
    return out


def run(client, fetcher=None, sleep=time.sleep, log=print, limit=200):
    """client: anything with due(limit) and report(run_id, results, note) (see storeops_upload.Client)."""
    due = client.due(limit)
    items = due.get("items") or []
    if not items:
        log("Price check: nothing due this week.")
        return {"ok": 0, "failed": 0, "blocked": 0}
    log("Price check: %d product pages to read (slowly, about 30 s apart)." % len(items))
    res = check_all(items, fetcher or Fetcher(), sleep=sleep, log=log)
    done = {r["id"] for r in res}
    skipped = len([i for i in items if i["id"] not in done])
    note = "%d skipped because their store blocked the check" % skipped if skipped else None
    out = client.report(due["run_id"], res, note)
    log("Price check sent: %s ok, %s failed, %s blocked%s." % (out.get("ok"), out.get("failed"), out.get("blocked"), "; " + note if note else ""))
    return out
