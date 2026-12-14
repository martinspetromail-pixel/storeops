"""Test sales.py against a pretend pricebook site (login cookie + Reports page + Export download).

Run: python3 tools/usb-sales/test_sales.py   (set SALES_BROWSER to a Chromium path if Edge isn't installed)
"""
import http.server
import importlib.util
import os
import shutil
import sys
import tempfile
import threading
from pathlib import Path

SRC = Path(__file__).resolve().parent / "sales.py"
os.environ.setdefault("SALES_BROWSER", "/opt/pw-browsers/chromium")
if Path(os.environ["SALES_BROWSER"]).is_dir():  # find the binary inside the folder
    os.environ["SALES_BROWSER"] = str(next(Path(os.environ["SALES_BROWSER"]).rglob("chrome")))


class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, ctype="text/html", extra=None):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        logged_in = "sid=ok" in (self.headers.get("Cookie") or "")
        if self.path == "/login":
            return self.send("ok", extra={"Set-Cookie": "sid=ok; Path=/; Max-Age=3600"})
        if not logged_in:
            return self.send('<h1>Sign in</h1><input aria-label="Password" type="password">')
        if self.path == "/":
            return self.send('<h1>Home</h1><a href="/reports">Reports</a>')
        if self.path == "/reports":
            return self.send('<h1>Reports</h1><a href="/export.csv" download>Export sales</a>')
        if self.path == "/export.csv":
            return self.send("item,qty,sales\nCoffee,3,6.00\n", "text/csv",
                             {"Content-Disposition": 'attachment; filename="sales report.csv"'})
        self.send_error(404)


RECORDING = '''import re
from playwright.sync_api import Playwright, sync_playwright, expect


def run(playwright: Playwright) -> None:
    browser = playwright.chromium.launch(channel="msedge", headless=False)
    context = browser.new_context(storage_state="C:\\\\old\\\\login.json")
    page = context.new_page()
    page.goto("URL/")
    page.get_by_role("link", name="Reports").click()
    with page.expect_download() as download_info:
        page.get_by_role("link", name="Export sales").click()
    download = download_info.value

    # ---------------------
    context.close()
    browser.close()


with sync_playwright() as playwright:
    run(playwright)
'''


def load(folder):
    shutil.copy(SRC, folder / "sales.py")
    spec = importlib.util.spec_from_file_location("sales_t", folder / "sales.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_port}"
    from playwright.sync_api import sync_playwright
    ok = True

    def check(name, cond):
        nonlocal ok
        print(("PASS " if cond else "FAIL ") + name)
        ok &= bool(cond)

    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        s = load(d)
        (d / "config.ini").write_text(f"[site]\nurl = {url}/\n")
        check("config read", s.site_url() == url + "/")

        # scrub drops typed passwords
        txt, hit = s.scrub('    page.get_by_label("Password").fill("hunter2")\n    page.fill("#user", "martin")\n')
        check("password scrubbed", hit and "hunter2" not in txt and "martin" in txt)

        # a "logged in" browser state, as step 1 would save it
        s.DATA.mkdir()
        with sync_playwright() as p:
            b = s.launch(p, headless=True)
            c = b.new_context()
            c.new_page().goto(url + "/login")
            c.storage_state(path=str(s.STATE))
            b.close()
        s.STEPS.write_text(RECORDING.replace("URL", url).replace("headless=False", "headless=True"))

        # run: replays clicks with the saved login and saves the file
        s.launch.__defaults__ = (True,)  # headless in the test
        check("run succeeds", s.do_run() == 0)
        files = list(s.OUT.glob("*.csv"))
        check("report saved", len(files) == 1 and "Coffee" in files[0].read_text())
        check("file name tidy", files and files[0].name.endswith("_sales_report.csv"))

        # logged out: plain message, no crash
        s.STATE.write_text('{"cookies": [], "origins": []}')
        for f in s.OUT.glob("*"):
            f.unlink()
        check("logged out -> fails cleanly", s.do_run() == 1)
        check("log mentions step 1", "step 1" in s.LOG.read_text())
    srv.shutdown()
    print("ALL PASS" if ok else "SOME FAILED")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
