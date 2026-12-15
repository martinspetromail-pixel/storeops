from recovery import *
from core import TZ,datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
class Recovery(unittest.TestCase):
    def setUp(self):
        t=TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root=Path(t.name)
    def plan(self,hour):
        return queue(self.root,'2026-12-11',datetime(2026,12,14,hour,tzinfo=TZ))
    def mark(self,d,s='Accepted by Gmail test'):
        f=self.root/('2026-12-'+str(d))
        f.mkdir()
        (f/'delivery.txt').write_text(s)
    def test_sunday_restart(self):
        self.mark(11)
        self.mark(12)
        self.assertEqual(self.plan(9),([],[]))
        self.assertEqual(self.plan(13),([date(2026,12,13)],[]))
        self.mark(13)
        self.assertEqual(self.plan(17),([],[]))
    def test_weekend(self):
        self.assertEqual(self.plan(8)[0],[date(2026,12,i) for i in (11,12)])
        self.assertEqual(self.plan(13)[0],[date(2026,12,i) for i in (11,12,13)])
    def test_hold(self):
        self.mark(11,"Unconfirmed")
        self.assertEqual(self.plan(7),([date(2026,12,12)],[date(2026,12,11)]))
    def test_newyear(self):
        self.assertEqual(latest(datetime(2027,1,1,13,tzinfo=TZ)),date(2026,12,31))
