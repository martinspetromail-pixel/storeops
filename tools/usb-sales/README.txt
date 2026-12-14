STOREOPS SALES REPORT - USB TEST
================================
Nothing gets installed. Everything stays on this USB key.
It uses the Edge browser that is already on the computer.

ONE TIME
0. Unzip first: right-click the zip > Extract All, and pick the USB key.
   Use the files ON THE KEY, not the ones inside the zip.
1. Open config.ini (double-click, it opens in Notepad).
   Paste the pricebook website address after "url = " and save.
2. Double-click 1-login.bat. A browser opens. Log in like normal.
   When you see the main page, just close the browser window.
   The black window should say "Login saved".
3. Double-click 2-record.bat. A browser opens, already logged in.
   Click through to the sales report and download it, the way you
   always do. Then close the browser window. Your clicks are saved.

EACH TIME
4. Double-click 3-get-report.bat. It does the clicks for you and saves
   the report in the "reports" folder on the key.

IF IT STOPS WORKING
- "Couldn't finish" usually means the website logged you out.
  Do step 1 again, then step 4.
- If the website changes its screens, do step 3 again.
- data\log.txt shows what happened each time.

SAFETY
- Your password is NOT saved. The key does keep you logged in, like a
  browser does, so keep the key safe. If it's lost, change your password.
- Delete the "data" folder to log the key out.
