from recovery import *
from core import TZ,datetime
from storeops_upload import Receipts
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
S=("1083","1053")
class Recovery(unittest.TestCase):
    def setUp(self):
        t=TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.rec=Receipts(Path(t.name))
    def plan(self,hour,day=14):
        return queue(self.rec,S,'2026-12-11',datetime(2026,12,day,hour,tzinfo=TZ))
    def mark(self,d,sites=S):
        for s in sites: self.rec.add(s,date(2026,12,d),{'status':'stored','report_id':'x','sha256':'0'*64})
    def days(self,plan): return sorted({d.day for d,_ in plan})
    def test_sunday_restart(self):
        # Monday Dec 14 before 1 PM: Saturday Dec 12 is the last due day; Sunday's sales are due at 1 PM.
        self.mark(11); self.mark(12)
        self.assertEqual(self.plan(9),[])
        self.assertEqual(self.plan(13),[(date(2026,12,13),s) for s in S])
        self.mark(13)
        self.assertEqual(self.plan(17),[])
    def test_weekend(self):
        self.assertEqual(self.days(self.plan(8)),[11,12])
        self.assertEqual(self.days(self.plan(13)),[11,12,13])
    def test_one_store_missing(self):
        self.mark(11); self.mark(12,("1083",))
        self.assertEqual(self.plan(9),[(date(2026,12,12),"1053")])
    def test_survives_restart(self):
        self.mark(11)
        again=Receipts(self.rec.root)
        self.assertTrue(again.has("1053",date(2026,12,11)))
        self.assertFalse(again.has("1053",date(2026,12,12)))
    def test_newyear(self):
        self.assertEqual(latest(datetime(2027,1,1,13,tzinfo=TZ)),date(2026,12,31))
        self.assertEqual([d for d,_ in queue(self.rec,("1053",),'2026-12-30',datetime(2027,1,1,13,tzinfo=TZ))],[date(2026,12,31),date(2026,12,30)])
    def test_long_catch_up_puts_last_week_first(self):
        # A year back: the last 7 due days come first, newest first, then the old days oldest first.
        p=[d for d,_ in queue(self.rec,("1053",),'2026-01-01',datetime(2026,12,17,13,tzinfo=TZ))]
        self.assertEqual(p[:8],[date(2026,12,16-i) for i in range(7)]+[date(2026,1,1)])
        self.assertEqual(p[-1],date(2026,12,9))
        self.assertEqual(len(p),len(set(p)))
        self.assertEqual(len(p),350)
    def test_daylight_saving(self):
        # Clocks change at 2 AM on these Sundays; 1 PM Toronto still decides the due day.
        for spring in (datetime(2027,3,14,12,59,tzinfo=TZ),datetime(2027,3,14,13,tzinfo=TZ)):
            self.assertEqual(latest(spring),date(2027,3,12) if spring.hour<13 else date(2027,3,13))
        self.assertEqual(latest(datetime(2026,11,1,13,tzinfo=TZ)),date(2026,10,31))
if __name__=="__main__": unittest.main()
