from storepick import *
from types import SimpleNamespace as NS
from unittest.mock import patch
import unittest,sys

def node(name,x,y,kind='TextControl',v=''):
    return NS(Name=name,ControlTypeName=kind,IsOffscreen=False,IsEnabled=True,HasKeyboardFocus=True,
           BoundingRectangle=NS(left=x,right=x+60,width=lambda:60,height=lambda:16,ycenter=lambda:y),
           v=v)
class Test(unittest.TestCase):
    def test_mismatch(self):
        self.assertFalse(matches("1053 (BU) - 1083","1083"))
        self.assertFalse(matches("10830","1083"))
        self.assertFalse(matches("English Retailer Admin","English Retailer"))
    def test_menu(self):
        for target in ["1083","1053"]:
            org=node("",90,100,"ComboBoxControl","1053 (BU) - Kincardine")
            role=node("",90,125,"ComboBoxControl","English Retailer")
            controls=[node("Other",50,22,"ComboBoxControl"),role,node("Role",10,125),org,node("Org Unit",10,100)]
            actions=[]
            def key(k,**kw):
                actions.append(k)
                if k=="{Down}": org.v="1083 (BU) - Port Elgin"
            org.SetFocus=lambda:None
            ui=NS(GetForegroundWindow=lambda:1,SendKeys=key)
            portal=NS(nodes=lambda w:controls,Stop=RuntimeError,value=lambda n:n.v,wait=lambda f,t:f(),
                    find=lambda w,x:x,mouse=lambda w,b:actions.append(b) or True,press=None)
            with patch.dict(sys.modules,portal=portal,uiautomation=ui),patch('time.sleep'):
                choose(NS(NativeWindowHandle=1),target,lambda s:None)
            self.assertEqual(actions[-1],"Continue")
            self.assertEqual("{Down}" in actions,target=="1083")
