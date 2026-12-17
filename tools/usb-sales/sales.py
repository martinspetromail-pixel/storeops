"""StoreOps sales report grabber — runs from a USB key, installs nothing.

Uses the Edge browser already on the computer. Three steps:
  login   open the pricebook site so a person can log in; the login is kept on the key
  record  watch a person click through to the sales report once and save the clicks
  run     replay those clicks and save the downloaded report into reports/
"""
import configparser
import datetime
import json
import os
import re
import subprocess
import sys
import threading
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
STATE = DATA / "login.json"      # browser login (cookies) for the pricebook site
STEPS = DATA / "steps.py"        # recorded clicks
OUT = HERE / "reports"
LOG = DATA / "log.txt"


def say(msg):
    print(msg)
    DATA.mkdir(exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(f"{datetime.datetime.now():%Y-%m-%d %H:%M}  {msg}\n")


def site_url():
    cfg = configparser.ConfigParser()
    cfg.read(HERE / "config.ini", encoding="utf-8")
    url = cfg.get("site", "url", fallback="").strip()
    if not url.startswith("http"):
        sys.exit("Open config.ini in Notepad and put the pricebook website address after 'url = '.")
    return url


def launch(playwright, headless=False):
    """Edge first (always on Windows), then Chrome. SALES_BROWSER overrides, for testing."""
    exe = os.environ.get("SALES_BROWSER")
    if exe:
        return playwright.chromium.launch(headless=headless, executable_path=exe)
    last = None
    for channel in ("msedge", "chrome"):
        try:
            return playwright.chromium.launch(headless=headless, channel=channel)
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"Couldn't start Edge or Chrome: {last}")


def do_login():
    from playwright.sync_api import sync_playwright
    url = site_url()
    DATA.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context(storage_state=str(STATE) if STATE.exists() else None)
        page = ctx.new_page()
        page.goto(url)
        print("\nLog in to the website in the browser window (tick 'remember me' if there is one).\n"
              "When you can see the main page, close the browser window (or press Enter here).\n")
        # Save the login every second while the browser is open, so closing the window is fine.
        done = threading.Event()
        threading.Thread(target=lambda: (input(), done.set()), daemon=True).start()
        saved = False
        while not done.is_set() and browser.is_connected() and ctx.pages:
            try:
                state = ctx.storage_state()  # read first, then write, so a closed window can't leave half a file
                tmp = STATE.with_suffix(".tmp")
                tmp.write_text(json.dumps(state), encoding="utf-8")
                os.replace(tmp, STATE)
                saved = True
                ctx.pages[0].wait_for_timeout(1000)
            except Exception:  # noqa: BLE001  (window closed mid-save)
                break
        try:
            browser.close()
        except Exception:  # noqa: BLE001
            pass
    say("Login saved. Next: 2-record." if saved and STATE.exists() else
        "Login was NOT saved. Run 1-login again and leave the black window open while you log in.")


def do_record():
    url = site_url()
    if not STATE.exists():
        sys.exit(f"No saved login found in {DATA}. Do step 1 (1-login) first, from the same folder.")
    raw = DATA / "steps_raw.py"
    print("\nA browser opens, already logged in. Click through to the sales report and download it,\n"
          "exactly as you normally do. Then close the browser window.\n")
    subprocess.run([sys.executable, "-m", "playwright", "codegen", "--target", "python",
                    "--channel", "msedge", "--load-storage", str(STATE), "-o", str(raw), url],
                   check=False)
    if not raw.exists():
        sys.exit("Nothing was recorded. Try step 2 again.")
    text, scrubbed = scrub(raw.read_text(encoding="utf-8"))
    STEPS.write_text(text, encoding="utf-8")
    raw.unlink()
    if "expect_download" not in text:
        say("Recorded, but no download was seen. Make sure you click the button that downloads the file.")
    else:
        say("Clicks recorded.")
    if scrubbed:
        say("Note: typed passwords were removed from the recording so they aren't stored on the key.")


def scrub(text):
    """Drop any typed password from the recording."""
    out, hit = [], False
    for line in text.splitlines():
        if ".fill(" in line and re.search(r"pass", line, re.I):
            out.append(re.sub(r"\S.*", "pass  # password removed", line, count=1))
            hit = True
        else:
            out.append(line)
    return "\n".join(out) + "\n", hit


def prepare(text):
    """Turn the recording into something that keeps the login and saves the downloads."""
    text = re.sub(r"playwright\.chromium\.launch\([^\n]*\)", "_launch(playwright)", text)
    text = re.sub(r"browser\.new_context\([^\n]*\)",
                  "browser.new_context(storage_state=_STATE, accept_downloads=True)", text)
    text = re.sub(r"^(\s*)(download\d*) = (download\d*_info)\.value\s*$",
                  r"\1\2 = \3.value\n\1_save(\2)", text, flags=re.M)
    text = re.sub(r"^(\s*)context\.close\(\)", r"\1context.storage_state(path=_STATE)\n\1context.close()",
                  text, flags=re.M)
    return text


def do_run():
    if not STEPS.exists():
        sys.exit("Do step 2 (2-record) first.")
    OUT.mkdir(exist_ok=True)
    saved = []
    stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M")

    def _save(download):
        name = re.sub(r"[^\w.\-]+", "_", download.suggested_filename or "report")
        dest = OUT / f"{stamp}_{name}"
        download.save_as(str(dest))
        saved.append(dest)

    code = prepare(STEPS.read_text(encoding="utf-8"))
    env = {"_launch": launch, "_save": _save, "_STATE": str(STATE), "__name__": "__steps__"}
    try:
        exec(compile(code, str(STEPS), "exec"), env)
    except Exception as e:  # noqa: BLE001
        say("Couldn't finish. If the website asked you to log in, do step 1 (1-login) again, then try again.")
        say(f"  details: {str(e).splitlines()[0][:200]}")
        with open(LOG, "a", encoding="utf-8") as f:
            traceback.print_exc(file=f)
        return 1
    if not saved:
        say("The clicks ran, but no file was downloaded.")
        return 1
    for f in saved:
        say(f"Saved {f.name} ({f.stat().st_size // 1024} KB) in the reports folder.")
    return 0


def check_unzipped():
    """Double-clicking inside a zip runs from a temp folder, so nothing is kept."""
    p = str(HERE).lower()
    if os.name == "nt" and (".zip" in p or "\\appdata\\local\\temp\\" in p):
        sys.exit("You're running this from inside the zip file. Unzip it onto the USB key first "
                 "(right-click the zip -> Extract All), then use the files on the key.")


if __name__ == "__main__":
    check_unzipped()
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    if step == "login":
        do_login()
    elif step == "record":
        do_record()
    elif step == "run":
        sys.exit(do_run())
    else:
        sys.exit("Use: sales.py login | record | run")
