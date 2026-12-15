from datetime import datetime
import ssl,smtplib,os,socket
def connect(log):
    context=ssl.create_default_context()
    for port in (587,465):
        client=None
        phase='connect'
        try:
            log(f"Gmail {port} | connecting")
            if port==587:
                client=smtplib.SMTP("smtp.gmail.com",port,timeout=14)
                phase='STARTTLS'
                log("Gmail 587 | starting TLS")
                client.starttls(context=context)
            else:
                client=smtplib.SMTP_SSL("smtp.gmail.com",port,timeout=14,context=context)
            phase='secure greeting'
            if client.ehlo()[0]!=250: raise smtplib.SMTPException()
            client.sock.settimeout(45)
            log(f"Gmail {port} | encrypted connection ready")
            return client
        except ssl.SSLCertVerificationError:
            if client: client.close()
            log("Certificate check failed. No login attempted. Check with IT.")
            return
        except (OSError,smtplib.SMTPException) as exc:
            if client: client.close()
            log(f"Gmail {port} | {phase} failed | {type(exc).__name__}")
    log("Neither connection worked. No credentials or email sent. Ask IT about approved mail delivery.")

def send(cfg,log,msg=None,marker=None):
    client=connect(log)
    if not client: return False
    try:
        log("Gmail | verifying sender login")
        client.login(cfg['sender'],cfg['mail'])
        if msg is None:
            log("Sender login succeeded. Test complete. No email sent.")
            return True
        with marker.open('x') as receipt:
            receipt.write("Unconfirmed. Check Sent before retrying.")
            receipt.flush()
            os.fsync(receipt.fileno())
        log("Gmail | transmitting two verified PDFs")
        client.send_message(msg)
        marker.write_text("Accepted by Gmail "+datetime.now().astimezone().isoformat())
        log("Gmail accepted both attachments for "+str(msg['To']))
        return True
    except smtplib.SMTPAuthenticationError as exc:
        log(f"Gmail rejected sender login ({exc.smtp_code}). Check sender and app password in option 1.")
    except (OSError,smtplib.SMTPException) as exc:
        if marker is not None and marker.exists():
            log("Delivery uncertain | "+type(exc).__name__+" | Verify Gmail Sent before any retry.")
        else: log("Login or local setup failed | "+type(exc).__name__+" | No message sent.")
    finally:
        client.close()
    return False
