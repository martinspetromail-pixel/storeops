import calendar,unittest
from datetime import date
from grid import *
class Grid(unittest.TestCase):
    def test_days(self):
        for first in (0,6):
            c=calendar.Calendar(first)
            for year in range(2024,2031):
                for month in range(1,13):
                    for r,week in enumerate(c.monthdayscalendar(year,month)):
                        for col,n in enumerate(week):
                            if n:
                                day=date(year,month,n)
                                self.assertEqual(cell(day,first),(r,col))
                                self.assertEqual(point(day,first,(10,30),(130,30),(10,48)),(10+20*col,30+18*r))
    def test_rollover(self):
        self.assertEqual(month_delta(date(2027,1,1),date(2026,12,31)),-1)
