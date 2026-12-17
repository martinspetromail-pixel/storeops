"""Big-day notice: Pricebook's "Message from webpage" ("Due to its extremely large size, only 450 rows ...") must be closed
with its own OK so the run carries on, and Run Report must not wait for the page (the notice blocked it)."""
from types import SimpleNamespace as NS
from unittest.mock import patch
import contextlib, sys, types, unittest, threading

TEXT = ("Due to its extremely large size, only 450 rows of the total rows in your report have been downloaded.  You can "
        "return to the Options tab, narrow your report options, and rerun the report; or you can click on the link at the "
        "bottom of this report to view the entire report in PDF format.")


def c(name, kind, kids=(), cls='', enabled=True):
    n = NS(Name=name, ControlTypeName=kind, ClassName=cls, IsEnabled=enabled, kids=list(kids), pressed=0)
    n.GetPattern = lambda pid, n=n: NS(Invoke=lambda: setattr(n, 'pressed', n.pressed + 1))
    return n


def walk(top, maxDepth=32):
    out = []
    def go(n, d):
        if d > maxDepth: return
        for k in n.kids: out.append((k, d)); go(k, d + 1)
    go(top, 1)
    return out


def load(roots):
    ui = types.ModuleType('uiautomation')
    ui.GetRootControl = lambda: NS(GetChildren=lambda: roots)
    ui.WalkControl = walk
    ui.PatternId = NS(InvokePattern=1)
    ui.UIAutomationInitializerInThread = contextlib.nullcontext
    ui.ControlFromHandle = lambda h: roots[0]
    stubs = {'uiautomation': ui, 'downloads': NS(snapshot=None, match=None), 'core': NS(STORES={}, verify=None)}
    with patch.dict(sys.modules, stubs):
        sys.modules.pop('portal', None)
        import portal
        sys.modules.pop('portal', None)
    return portal


class Test(unittest.TestCase):
    def test_finds_the_big_report_ok(self):
        ok = c('OK', 'ButtonControl')
        box = c('Message from webpage', 'WindowControl', [c('', 'PaneControl', [c(TEXT, 'TextControl'), ok])], '#32770')
        p = load([c('Sales Mix Report - Edge', 'WindowControl', cls='Chrome_WidgetWin_1'), box])
        self.assertIs(p.large_notice(), ok)

    def test_notice_inside_the_edge_window(self):
        ok = c('OK', 'ButtonControl')
        edge = c('Pricebook', 'WindowControl', [c('Message from webpage', 'PaneControl', [c(TEXT, 'TextControl'), ok, c('Close', 'ButtonControl')])], 'Chrome_WidgetWin_1')
        self.assertIs(load([edge]).large_notice(), ok)

    def test_leaves_other_messages_alone(self):
        other = c('Message from webpage', 'WindowControl', [c('Are you sure you want to delete this?', 'TextControl'), c('OK', 'ButtonControl'), c('Cancel', 'ButtonControl')], '#32770')
        other_title = c('Windows Security', 'WindowControl', [c(TEXT, 'TextControl'), c('OK', 'ButtonControl')], '#32770')
        two_ok = c('Message from webpage', 'WindowControl', [c(TEXT, 'TextControl'), c('OK', 'ButtonControl'), c('OK', 'ButtonControl')], '#32770')
        self.assertIsNone(load([other, other_title, two_ok]).large_notice())

    def test_run_report_does_not_wait(self):
        run = c('Run Report', 'ButtonControl')
        page = c('Pricebook', 'WindowControl', [run], 'Chrome_WidgetWin_1'); page.NativeWindowHandle = 7
        p = load([page])
        gate = threading.Event()
        # The press itself blocks (as it does while Pricebook's notice is open); run_report must return anyway.
        run.GetPattern = lambda pid: NS(Invoke=lambda: gate.wait(5))
        hit = []
        run.GetPattern = lambda pid: NS(Invoke=lambda: hit.append(1) or gate.wait(5))
        t = threading.Thread(target=p.run_report, args=(page,)); t.start(); t.join(2)
        self.assertFalse(t.is_alive())
        for _ in range(50):
            if hit: break
            threading.Event().wait(.02)
        self.assertEqual(hit, [1])   # and Run Report really was pressed
        gate.set()


    def test_windows_dialog_is_closed_with_its_ok(self):
        # Windows' view of the notice: a #32770 dialog with a text and one OK button (control id 2 here).
        wins = {1: ('Chrome_WidgetWin_1', 'Edge', []), 10: ('#32770', 'Message from webpage', [11, 12, 13]),
                11: ('Static', '', []), 12: ('Static', TEXT, []), 13: ('Button', 'OK', []),
                20: ('#32770', 'Message from webpage', [21, 22, 23]), 21: ('Static', 'Delete this?', []), 22: ('Button', 'OK', []), 23: ('Button', 'Cancel', [])}
        posted = []
        g = types.ModuleType('win32gui')
        g.EnumWindows = lambda f, x: [f(h, x) for h in (1, 20, 10)]
        g.EnumChildWindows = lambda h, f, x: [f(c, x) for c in wins[h][2]]
        g.GetClassName = lambda h: wins[h][0]
        g.GetWindowText = lambda h: wins[h][1]
        g.IsWindowVisible = lambda h: True
        g.GetDlgCtrlID = lambda h: 2 if h == 13 else 1
        g.PostMessage = lambda *a: posted.append(a)
        con = types.ModuleType('win32con'); con.WM_COMMAND = 0x111
        p = load([])
        with patch.dict(sys.modules, {'win32gui': g, 'win32con': con}):
            self.assertTrue(p._notice_win32())
            self.assertEqual(posted, [(10, 0x111, 2, 13)])   # only the big-report notice, with its own OK
            wins[12] = ('Static', 'Something else', [])
            posted.clear()
            self.assertFalse(p._notice_win32()); self.assertEqual(posted, [])

    def test_close_notice_falls_back_to_ui_automation(self):
        ok = c('OK', 'ButtonControl')
        box = c('Message from webpage', 'WindowControl', [c(TEXT, 'TextControl'), ok], '#32770')
        p = load([box])
        with patch.dict(sys.modules, {'win32gui': None}):
            self.assertTrue(p.close_notice())
        for _ in range(50):
            if ok.pressed: break
            threading.Event().wait(.02)
        self.assertEqual(ok.pressed, 1)
        p2 = load([c('Edge', 'WindowControl', cls='Chrome_WidgetWin_1')])
        with patch.dict(sys.modules, {'win32gui': None}):
            self.assertFalse(p2.close_notice())


class ClosePricebook(unittest.TestCase):
    """Pricebook won't open twice, so every Edge window is closed first (the owner doesn't use Edge otherwise).
    Windows that aren't Edge (the Sales Mix console, other browsers) are never touched."""
    def setUp(self):
        self.log = []

    def win(self, h, edge=True, tabs=1, closes=True):
        w = c('w', 'WindowControl', [c('', 'TabItemControl') for _ in range(tabs)], 'Chrome_WidgetWin_1')
        w.NativeWindowHandle = h; w.edge = edge; w.closed = False
        w.GetWindowPattern = lambda w=w: NS(Close=lambda: setattr(w, 'closed', w.closed or closes))
        return w

    def setup(self, wins):
        p = load([])
        p.windows = lambda: [w for w in wins if not w.closed]
        p.edge_window = lambda w, e: w.edge
        return p

    def test_closes_every_edge_window_even_with_tabs(self):
        a, b, chrome = self.win(1, tabs=4), self.win(2), self.win(3, edge=False)
        p = self.setup([a, b, chrome])
        with patch('time.sleep'):
            self.assertEqual(p.close_pricebook('edge', self.log.append), 2)
        self.assertTrue(a.closed and b.closed); self.assertFalse(chrome.closed)

    def test_nothing_open_nothing_done(self):
        p = self.setup([self.win(3, edge=False)])
        self.assertEqual(p.close_pricebook('edge', self.log.append), 0); self.assertEqual(self.log, [])

    def test_stuck_window_ends_edge(self):
        stuck = self.win(1, closes=False)
        p = self.setup([stuck])
        ran = []
        def kill(cmd, **kw):
            ran.append(cmd); stuck.closed = True
        with patch('time.sleep'), patch('time.monotonic', side_effect=[0, 1, 100]), patch('subprocess.run', kill):
            self.assertEqual(p.close_pricebook('edge', self.log.append), 1)
        self.assertEqual(ran, [['taskkill', '/IM', 'msedge.exe', '/F']])

    def test_edge_that_wont_end_stops_the_run(self):
        p = self.setup([self.win(1, closes=False)])
        with patch('time.sleep'), patch('time.monotonic', side_effect=[0, 1, 100]), patch('subprocess.run'):
            with self.assertRaises(p.Stop):
                p.close_pricebook('edge', self.log.append)


if __name__ == '__main__':
    unittest.main()
