GAS PRICE WATCH
===============
Checks GasBuddy every hour (6 am to 10 pm) for regular gas in Kincardine and
Port Elgin. If any station in town is cheaper than your Canadian Tire station,
you get a Windows pop-up (and a phone alert if you turn that on). You only get
told once per price change, not every hour.

SET UP (on the home OR the work computer - pick one, or you get double alerts)
1. Copy this whole gas-watch folder to Documents.
2. Double-click Install.bat. It sets up the hourly check and runs a test.
   The test lists every station it found with its price. "ME" marks yours.
3. If "ME" is on the wrong station, or missing, open settings.json in Notepad
   and put part of your street address in MyStationAddress, e.g. "Durham".

TEST ANY TIME: double-click Test.bat.
STOP IT:       double-click Uninstall.bat.
WHAT IT DID:   open gas-watch.log.

PHONE ALERTS (optional)
1. Install the free "ntfy" app on your phone.
2. In the app, subscribe to a made-up hard-to-guess name, e.g. martin-gas-8k2q.
3. Put that same name in settings.json: "PhoneTopic": "martin-gas-8k2q"

SETTINGS (settings.json)
AlertWhenCheaperByAtLeast   cents; 0.1 means any cheaper price
IgnorePricesOlderThanHours  skip prices nobody has updated in this long
StartHour / EndHour         only check between these hours (24-hour clock)
DesktopPopup                true or false

Note: the computer must be on and you must be signed in for it to run.
The price it uses for your station is whatever GasBuddy shows for it.
