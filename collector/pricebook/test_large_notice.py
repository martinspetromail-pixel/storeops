"""Big-day notice: Pricebook's "Message from webpage" ("Due to its extremely large size, only 450 rows ...") must be closed
with its own OK so the run carries on, and Run Report must not wait for the page (the notice blocked it)."""
from types import SimpleNamespace as NS
from unittest.mock import patch
import sys, types, unittest, threading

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
    ui.UIAutomationInitializerInThread = lambda: NS(__enter__=lambda s: s, __exit__=lambda *a: False)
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
        t = threading.Thread(target=p.run_report, args=(page,)); t.start(); t.join(2)
        self.assertFalse(t.is_alive())
        gate.set()


if __name__ == '__main__':
    unittest.main()
