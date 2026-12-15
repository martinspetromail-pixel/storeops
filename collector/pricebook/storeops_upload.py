"""Send verified daily Sales Mix PDFs to StoreOps (replaces the Gmail step in V15).

Pure Python, no Windows parts, so it is tested on any machine. Nothing here opens Edge.
- Client: HTTPS to the StoreOps salesmix-upload function with the device key. TLS checks stay on and
  redirects are refused. Temporary problems (timeouts, 429, 5xx) are Temporary; a wrong key, unknown store
  or a rejected file is Stop (shown, never retried blindly).
- Receipts: what StoreOps has confirmed, per report type + business unit + business date, kept in
  receipts.json next to the reports (written atomically). A day is done only when every store has a receipt.
  Local files alone never count as sent.
"""
import hashlib, json, os, random, socket, ssl, time, urllib.error, urllib.parse, urllib.request, uuid
from datetime import date, timedelta
from pathlib import Path

DEFAULT_URL = "https://fldiqxjbjbikoahwbwox.supabase.co/functions/v1/salesmix-upload"
REPORT = "sales_mix"


class Stop(Exception):
    """Needs a person: bad device key, store not set up, file rejected, or a different copy already received."""


class Blocked(Stop):
    """Setup problem for every report (device key, address, certificate, store not set up): stop the whole run."""


class Temporary(Exception):
    def __init__(self, msg, retry_after=None):
        super().__init__(msg)
        self.retry_after = retry_after


class Unknown(Temporary):
    """The request may or may not have reached StoreOps (reply lost). Check receipts before sending again."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise Blocked("StoreOps address redirected to " + str(newurl) + ". Check the upload address in setup.")


def check_url(url):
    u = urllib.parse.urlparse(url or "")
    local = u.hostname in ("127.0.0.1", "localhost")
    if u.scheme != "https" and not (local and u.scheme == "http"):
        raise Blocked("The StoreOps upload address must start with https://")
    if not u.hostname:
        raise Blocked("The StoreOps upload address is not complete")
    return url


class Client:
    def __init__(self, url, key, timeout=60):
        self.url = check_url(url)
        if not (key or "").startswith("smx_") or len(key) != 68:
            raise Blocked("StoreOps device key missing or incomplete. Use setup (option 1).")
        self.key = key
        self.timeout = timeout
        handlers = [_NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context())]
        self.opener = urllib.request.build_opener(*handlers)

    def _call(self, action, body, ctype):
        q = "" if action == "upload" else "?action=" + action
        req = urllib.request.Request(self.url + q, data=body, method="POST",
                                     headers={"Content-Type": ctype, "X-StoreOps-Device": self.key,
                                              "User-Agent": "StoreOpsSalesMix/16"})
        try:
            with self.opener.open(req, timeout=self.timeout) as r:
                return r.status, _json(r.read()), r.headers
        except urllib.error.HTTPError as e:
            return e.code, _json(e.read()), e.headers
        except Stop:
            raise
        except (urllib.error.URLError, OSError) as e:
            reason = e.reason if isinstance(e, urllib.error.URLError) else e
            if isinstance(reason, ssl.SSLCertVerificationError):
                raise Blocked("Certificate check failed for StoreOps. Nothing sent. Check with IT.")
            never_sent = isinstance(reason, (ConnectionRefusedError, socket.gaierror))
            if action == "upload" and not never_sent:
                raise Unknown("No reply from StoreOps (" + type(reason).__name__ + ")")
            raise Temporary("Could not reach StoreOps (" + type(reason).__name__ + ")")

    def _result(self, code, data, headers):
        if code in (200, 201, 409) and isinstance(data, dict) and data.get("status") in ("ok", "stored", "duplicate", "review"):
            return data
        err = (data or {}).get("error") or (data or {}).get("status") or ("HTTP " + str(code))
        if code in (429, 500, 502, 503, 504):
            ra = (headers or {}).get("Retry-After") if headers else None
            raise Temporary("StoreOps busy: " + str(err), int(ra) if ra and str(ra).isdigit() else None)
        if code == 401:
            raise Blocked("StoreOps did not accept this device key. Make a new key in StoreOps (Sales reports page) and enter it in setup.")
        if code == 403:
            raise Blocked("StoreOps: " + str(err))
        raise Stop("StoreOps refused the file: " + str(err))

    def ping(self):
        return self._result(*self._call("ping", b"{}", "application/json"))

    def receipts(self, first, last):
        body = json.dumps({"from": str(first), "to": str(last)}).encode()
        return self._result(*self._call("receipts", body, "application/json")).get("receipts", [])

    def upload(self, site, day, data, name):
        sha = hashlib.sha256(data).hexdigest()
        fields = {"report_type": REPORT, "business_unit": site, "business_date": str(day), "sha256": sha}
        body, ctype = _multipart(fields, name, data)
        return self._result(*self._call("upload", body, ctype))


def _json(raw):
    try:
        return json.loads(raw.decode("utf8") or "null")
    except Exception:
        return None


def _multipart(fields, name, data):
    b = "----StoreOps" + uuid.uuid4().hex
    out = []
    for k, v in fields.items():
        out.append(("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (b, k, v)).encode())
    out.append(("--%s\r\nContent-Disposition: form-data; name=\"file\"; filename=\"%s\"\r\nContent-Type: application/pdf\r\n\r\n" % (b, name)).encode())
    out.append(data)
    out.append(("\r\n--%s--\r\n" % b).encode())
    return b"".join(out), "multipart/form-data; boundary=" + b


def key(site, day):
    return "%s|%s|%s" % (REPORT, site, day)


class Receipts:
    """receipts.json: confirmed by StoreOps. state.json: last error per store/day (shown in the menu)."""

    def __init__(self, root):
        self.root = Path(root)
        self.path = self.root / "receipts.json"
        self.state_path = self.root / "upload_state.json"
        self.data = _load(self.path)
        self.state = _load(self.state_path)

    def has(self, site, day):
        return key(site, day) in self.data

    def get(self, site, day):
        return self.data.get(key(site, day))

    def add(self, site, day, r):
        self.data[key(site, day)] = {"sha256": r.get("sha256"), "report_id": r.get("report_id"),
                                     "status": r.get("status"), "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
        _save(self.path, self.data)
        if self.state.pop(key(site, day), None) is not None:
            _save(self.state_path, self.state)

    def error(self, site, day, msg, stop):
        s = self.state.get(key(site, day), {"attempts": 0})
        s.update(error=str(msg)[:300], stop=bool(stop), attempts=s.get("attempts", 0) + 1, at=time.strftime("%Y-%m-%dT%H:%M:%S%z"))
        self.state[key(site, day)] = s
        _save(self.state_path, self.state)

    def last_error(self, site, day):
        return self.state.get(key(site, day))


def _load(p):
    try:
        return json.loads(Path(p).read_text(encoding="utf8"))
    except FileNotFoundError:
        return {}
    except ValueError:
        Path(p).replace(Path(str(p) + ".damaged"))   # keep it for a look; StoreOps receipts are fetched again
        return {}


def _save(p, obj):
    tmp = Path(str(p) + ".tmp")
    with open(tmp, "w", encoding="utf8") as f:
        json.dump(obj, f, indent=1, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, p)


def due_days(first, last):
    d = date.fromisoformat(str(first))
    while d <= last:
        yield d
        d += timedelta(days=1)


def pending(receipts, sites, first, last):
    """(day, site) still without a StoreOps receipt, oldest first."""
    return [(d, s) for d in due_days(first, last) for s in sites if not receipts.has(s, d)]


def reconcile(client, receipts, first, last, log=print):
    """Take what StoreOps already has (e.g. after a lost reply, or before the first backfill)."""
    n = 0
    # StoreOps answers at most 400 days per question, so ask a year at a time (a start date a year or more back).
    start, last = date.fromisoformat(str(first)), date.fromisoformat(str(last))
    while start <= last:
        end = min(last, start + timedelta(days=365))
        for r in client.receipts(start, end):
            if r.get("report_type", REPORT) != REPORT or r.get("status") != "stored":
                continue
            d = date.fromisoformat(r["business_date"])
            if not receipts.has(r["business_unit"], d):
                receipts.add(r["business_unit"], d, dict(r, status="stored"))
                n += 1
        start = end + timedelta(days=1)
    if n:
        log("StoreOps already had %d report(s); marked as sent." % n)
    return n


def send(client, receipts, site, day, data, name, verify, log=print, tries=3, sleep=time.sleep):
    """Upload one verified PDF. Returns the receipt. Raises Stop, or Temporary after `tries` attempts."""
    if receipts.has(site, day):
        return receipts.get(site, day)
    sha = verify(data, site, day)              # the exact bytes that will be sent
    for attempt in range(1, tries + 1):
        try:
            r = client.upload(site, day, data, name)
        except Blocked:
            raise
        except Stop as e:
            receipts.error(site, day, e, True)
            raise
        except Temporary as e:
            if isinstance(e, Unknown):
                # The file may have arrived. Ask before sending again.
                try:
                    for x in client.receipts(day, day):
                        if x.get("business_unit") == site and x.get("sha256") == sha:
                            log("%s %s | reply was lost but StoreOps has it" % (site, day))
                            receipts.add(site, day, dict(x, status="stored" if x.get("status") == "stored" else x.get("status")))
                            return receipts.get(site, day)
                except Temporary:
                    pass
            receipts.error(site, day, e, False)
            if attempt == tries:
                raise
            wait = min(300, e.retry_after if e.retry_after is not None else 15 * 2 ** (attempt - 1) + random.uniform(0, 5))
            log("%s %s | %s | trying again in %d s" % (site, day, e, wait))
            sleep(wait)
            continue
        if r.get("sha256") and r["sha256"] != sha:
            raise Stop("StoreOps receipt does not match the file sent")
        receipts.add(site, day, r)
        if r["status"] == "review":
            log("%s %s | StoreOps already had a different copy for this day. Kept for review in StoreOps; nothing replaced." % (site, day))
        else:
            log("%s %s | StoreOps %s (receipt %s)" % (site, day, "already had it" if r["status"] == "duplicate" else "saved it", r.get("report_id")))
        return receipts.get(site, day)
