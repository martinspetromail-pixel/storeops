from unittest.mock import patch,MagicMock
import tempfile,unittest
from pathlib import Path
import mailer
class Mail(unittest.TestCase):
    def test_paths(self):
        cfg=dict(sender='example',mail='example')
        with tempfile.TemporaryDirectory() as tmp,patch('mailer.smtplib.SMTP') as a,patch('mailer.smtplib.SMTP_SSL') as b:
            path=Path(tmp)/'delivery.txt'
            log=MagicMock()
            msg={'To':'test'}
            for c in (a,b): c.return_value.ehlo.return_value=(250,b'OK')
            assert mailer.send(cfg,log)
            a.return_value.starttls.assert_called_once()
            a.return_value.send_message.assert_not_called()
            a.side_effect=TimeoutError
            assert mailer.send(cfg,log,msg,path)
            assert path.read_text().startswith('Accepted by Gmail ')
            b.return_value.send_message.assert_called_once()
            assert not mailer.send(cfg,log,msg,path)
            b.return_value.send_message.assert_called_once()
            path.unlink()
            b.return_value.send_message.side_effect=TimeoutError
            assert not mailer.send(cfg,log,msg,path)
            assert path.read_text().startswith('Unconfirmed')
            path.unlink()
            b.side_effect=TimeoutError
            assert not mailer.send(cfg,log,msg,path)
            assert not path.exists()
