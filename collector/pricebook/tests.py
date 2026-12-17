from core import *
from datetime import date
import unittest
def sample(site):
    return f"Sales Mix Report Business Unit: {site} - {STORES[site]} Start Business Date: 12/13/2026 End Business Date: 12/13/2026"
d=date(2026,12,13)
class Test(unittest.TestCase):
    def test_dates(self):
        for month,offset in [(1,5),(7,4)]:
            self.assertIsNone(due(datetime(2026,month,1,12,59,tzinfo=TZ)))
            t=datetime(2026,month,1,13,tzinfo=TZ)
            self.assertEqual(due(t),t.date()-timedelta(days=1))
            self.assertEqual(t.utcoffset(),timedelta(hours=-offset))
    def test_header(self):
        check(sample("1083"),"1083",d)
        for text in [sample("1053"),sample("1083").replace("12/13","12/12",1),sample("1083")[:-1], ""]:
            with self.assertRaises(ValueError): check(text,"1083",d)
    def test_partial(self):
        with self.assertRaises(ValueError): verify(b"%PDF-","1083",d)
if __name__=="__main__": unittest.main()
