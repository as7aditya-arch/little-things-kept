"""Email "something new is up" from the owner's Gmail. Run by announce.yml.

Secrets (GitHub > Settings > Secrets and variables > Actions):
  GMAIL_ADDRESS, GMAIL_APP_PASSWORD, FRIEND_EMAIL
SEND_TO=test mails the owner only; SEND_TO=friend mails the friend.
python3 announce.py --preview out.html   writes the design and sends nothing.
"""
import hashlib, os, re, smtplib, sys, time, urllib.request
from email.message import EmailMessage
from pathlib import Path

SITE = "https://as7aditya-arch.github.io/little-things-kept/"
SUBJECT = "something new, kept."


def whats_new(songs, memories):
    bits = []
    if songs: bits.append("a new song" if songs == 1 else f"{songs} new songs")
    if memories: bits.append("a new memory" if memories == 1 else f"{memories} new memories")
    if not bits: raise SystemExit("nothing to announce: set songs and/or memories")
    return " and ".join(bits), ("is" if songs + memories == 1 else "are")


def bodies(songs, memories):
    what, verb = whats_new(songs, memories)
    line = f"{what} {verb} waiting for you."
    text = f"psst.\n\n{line}\nyou know the password.\n\nopen it: {SITE}\n\nlittle things, kept.\n"
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light"><title>{SUBJECT}</title></head>
<body style="margin:0;padding:0;background:#fbf9f4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fbf9f4;"><tr><td align="center" style="padding:48px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#fbf9f4;border:1px dashed #a8a194;border-radius:4px;"><tr><td style="padding:34px 30px 30px;font-family:'Courier New',Courier,monospace;color:#1e1b17;">
<p style="margin:0 0 26px;font-size:12px;letter-spacing:1px;color:#6f695e;">&#9834; for you</p>
<p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:46px;line-height:1;">psst.</p>
<p style="margin:0 0 6px;font-size:16px;line-height:1.6;">{line}</p>
<p style="margin:0 0 30px;font-size:16px;line-height:1.6;">you know the password.</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#1e1b17;border-radius:99px;"><a href="{SITE}" style="display:inline-block;padding:13px 28px;font-family:'Courier New',Courier,monospace;font-size:14px;letter-spacing:1px;color:#fbf9f4;text-decoration:none;">open it</a></td></tr></table>
<p style="margin:26px 0 0;font-size:12px;line-height:1.6;color:#6f695e;">or go here:<br><a href="{SITE}" style="color:#8a5a2a;word-break:break-all;">{SITE}</a></p>
</td></tr></table>
<p style="margin:22px 0 0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:16px;color:#6f695e;">little things, kept.</p>
</td></tr></table></body></html>"""
    return text, html


def wait_until_live(local=Path("vault/manifest.bin"), tries=60, pause=10):
    want = hashlib.sha256(local.read_bytes()).hexdigest()
    for _ in range(tries):
        try:
            got = urllib.request.urlopen(f"{SITE}vault/manifest.bin?check={time.time()}", timeout=30).read()
            if hashlib.sha256(got).hexdigest() == want: return
        except OSError:
            pass
        time.sleep(pause)
    raise SystemExit("the update is not live yet, so no email was sent")


def main():
    songs, memories = int(os.environ.get("SONGS") or 0), int(os.environ.get("MEMORIES") or 0)
    if min(songs, memories) < 0: raise SystemExit("counts cannot be negative")
    text, html = bodies(songs, memories)
    if sys.argv[1:2] == ["--preview"]:
        Path(sys.argv[2]).write_text(html); return
    mode = os.environ.get("SEND_TO", "test")
    if mode not in ("test", "friend"): raise SystemExit("SEND_TO must be test or friend")
    needed = ["GMAIL_ADDRESS", "GMAIL_APP_PASSWORD"] + (["FRIEND_EMAIL"] if mode == "friend" else [])
    missing = [n for n in needed if not os.environ.get(n, "").strip()]
    if missing: raise SystemExit("missing secrets: " + ", ".join(missing))
    me = os.environ["GMAIL_ADDRESS"].strip()
    password = "".join(os.environ["GMAIL_APP_PASSWORD"].split())      # Google shows it with spaces
    looks_ok = lambda a: re.fullmatch(r"[^@\s<>,;]+@[^@\s<>,;]+\.[A-Za-z]{2,}", a)
    if not looks_ok(me): raise SystemExit("GMAIL_ADDRESS is not a full email address")
    if not re.fullmatch(r"[A-Za-z]{16}", password): raise SystemExit("GMAIL_APP_PASSWORD is not a 16-letter app password")
    if mode == "friend" and not looks_ok(os.environ["FRIEND_EMAIL"].strip()): raise SystemExit("FRIEND_EMAIL is not a full email address")
    msg = EmailMessage()
    msg["Subject"] = ("[test] " if mode == "test" else "") + SUBJECT
    msg["From"] = me
    msg["To"] = me if mode == "test" else os.environ["FRIEND_EMAIL"].strip()
    msg.set_content(text); msg.add_alternative(html, subtype="html")
    wait_until_live()
    stage = "connecting"
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
            stage = "signing in"; s.ehlo(); s.user, s.password = me, password
            s.auth("PLAIN", s.auth_plain)      # one attempt only: login() retries and hides the real refusal
            stage = "sending"; s.send_message(msg)
    except (smtplib.SMTPException, OSError) as e:      # logs are public: say what failed, never an address
        raise SystemExit(f"email not sent: failed while {stage} ({type(e).__name__} {getattr(e, 'smtp_code', '')})") from None
    print("sent:", mode)


if __name__ == "__main__":
    main()
