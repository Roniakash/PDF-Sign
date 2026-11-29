"""Outgoing email over SMTP, configured by the MAIL_* settings in backend/.env."""
import html as html_lib
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from pathlib import Path

from dotenv import load_dotenv

# Real environment variables win over the file, so Docker / hosting can override it.
load_dotenv(Path(__file__).resolve().parent / ".env")


class MailError(Exception):
    """The email could not be sent."""


def _setting(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


# The logo travels inside the email itself (no external image to block or track),
# and the HTML refers to it as "cid:oxbow-logo".
LOGO_FILE = Path(__file__).resolve().parent / "assets" / "oxbow_intellect_logo.jpeg"
LOGO_CID = "oxbow-logo"


def send_mail(to: str, subject: str, text: str, html: str | None = None) -> None:
    host = _setting("MAIL_HOST")
    username = _setting("MAIL_USERNAME")
    password = _setting("MAIL_PASSWORD")
    if not host or not username or not password:
        raise MailError("Email is not configured (set the MAIL_* values in backend/.env).")
    port = int(_setting("MAIL_PORT", "587"))
    encryption = _setting("MAIL_ENCRYPTION", "tls").lower()
    from_address = _setting("MAIL_FROM_ADDRESS") or username
    from_name = _setting("MAIL_FROM_NAME") or _setting("APP_NAME", "PDFMitro")

    message = EmailMessage()
    message["From"] = formataddr((from_name, from_address))
    message["To"] = to
    message["Subject"] = subject
    # Complete, well-formed headers: mail filters treat messages that lack them as suspect.
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=from_address.rpartition("@")[2] or None)
    message["Reply-To"] = formataddr((from_name, from_address))
    message["Auto-Submitted"] = "auto-generated"  # a one-off system email, not a newsletter
    message.set_content(text)
    if html:
        message.add_alternative(html, subtype="html")
        html_part = message.get_body(("html",))
        if isinstance(html_part, EmailMessage) and f"cid:{LOGO_CID}" in html and LOGO_FILE.is_file():
            html_part.add_related(
                LOGO_FILE.read_bytes(), "image", "jpeg",
                cid=f"<{LOGO_CID}>", filename="oxbow-intellect.jpg", disposition="inline",
            )

    context = ssl.create_default_context()
    try:
        if encryption == "ssl":
            server = smtplib.SMTP_SSL(host, port, timeout=20, context=context)
        else:
            server = smtplib.SMTP(host, port, timeout=20)
        with server:
            if encryption == "tls":
                server.starttls(context=context)
            server.login(username, password)
            server.send_message(message)
    except (smtplib.SMTPException, OSError) as exc:
        raise MailError(str(exc)) from exc


# ── Email design ──────────────────────────────────────────────────────────────
# Built the way email clients need: tables and inline styles only, no scripts or
# external files, a 600px-wide body, and solid colours behind every gradient for
# the clients that ignore gradients.
FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
INK = "#161d33"      # headings
BODY = "#47516b"     # running text
MUTED = "#7a8499"    # small print
BRAND = "#1a2c5e"    # Oxbow navy
ACCENT = "#6c63ff"   # the app's violet
P = f'style="margin:0 0 12px 0;{FONT}font-size:15px;line-height:1.65;color:{BODY};"'


def _logo(height: int) -> str:
    width = round(height * 200 / 63)  # the logo file is 200 x 63
    if not LOGO_FILE.is_file():
        return f'<span style="{FONT}font-size:18px;font-weight:700;color:{BRAND};">Oxbow Intellect</span>'
    return (
        f'<img src="cid:{LOGO_CID}" width="{width}" height="{height}" alt="Oxbow Intellect" '
        f'style="display:block;border:0;outline:none;text-decoration:none;width:{width}px;height:{height}px;">'
    )


def _layout(app_name: str, preheader: str, badge: str, emoji: str, headline: str, lead: str, content: str, footer: str) -> str:
    """
    The shared frame: logo, a coloured hero (badge, emoji, headline, one-line lead),
    the email's own content, a thank-you panel, and the footer.
    """
    return f"""\
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>{headline}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef1f8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#eef1f8;">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef1f8;">
<tr><td align="center" style="padding:28px 14px 36px 14px;">

  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">

    <!-- Logo -->
    <tr><td align="center" style="padding:4px 0 22px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="background-color:#ffffff;border-radius:12px;padding:10px 18px;">{_logo(38)}</td></tr>
      </table>
    </td></tr>

    <!-- Card -->
    <tr><td style="background-color:#ffffff;border-radius:20px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

        <!-- Hero -->
        <tr><td align="center" bgcolor="{BRAND}"
                style="background-color:{BRAND};background-image:linear-gradient(135deg,#16213e 0%,#27358a 55%,{ACCENT} 100%);border-radius:20px 20px 0 0;padding:38px 32px 40px 32px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
            <tr><td style="background-color:#3a4a9c;background-color:rgba(255,255,255,0.16);border-radius:999px;padding:6px 14px;{FONT}font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#ffffff;">{badge}</td></tr>
          </table>
          <div style="font-size:44px;line-height:1;margin:20px 0 14px 0;">{emoji}</div>
          <h1 style="margin:0 0 10px 0;{FONT}font-size:28px;line-height:1.25;font-weight:800;letter-spacing:-0.4px;color:#ffffff;">{headline}</h1>
          <p style="margin:0;{FONT}font-size:15px;line-height:1.6;color:#d9defa;">{lead}</p>
        </td></tr>

        <!-- Content -->
        <tr><td style="padding:34px 36px 10px 36px;{FONT}color:{INK};">
          {content}
        </td></tr>

        <!-- Thank you -->
        <tr><td style="padding:14px 36px 34px 36px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" style="background-color:#f4f2ff;border-radius:14px;padding:22px 20px;{FONT}">
              <div style="font-size:18px;line-height:1.3;font-weight:800;color:{INK};">Thank you for choosing <span style="color:{ACCENT};">{app_name}</span></div>
              <div style="margin-top:6px;font-size:13.5px;line-height:1.6;color:{BODY};">Questions? Just reply to this email and we will help.</div>
            </td></tr>
          </table>
        </td></tr>

      </table>
    </td></tr>

    <!-- Footer -->
    <tr><td align="center" style="padding:24px 22px 0 22px;{FONT}font-size:12.5px;line-height:1.65;color:{MUTED};">
      {footer}
    </td></tr>
    <tr><td align="center" style="padding:14px 22px 0 22px;{FONT}font-size:12.5px;line-height:1.65;color:{MUTED};">
      <strong style="color:{BODY};">{app_name}</strong> &middot; by Oxbow Intellect
    </td></tr>
  </table>

</td></tr>
</table>
</body>
</html>"""


def _code_panel(code: str, minutes: int) -> str:
    """The code in digit boxes, with the validity and do-not-share notes."""
    # One cell per digit: reads well and stays intact in every email client
    digits = "".join(
        f'<td align="center" width="46" style="width:46px;height:58px;background-color:#ffffff;border:1.5px solid #d9dcf5;'
        f"border-radius:12px;font-family:Consolas,'Courier New',monospace;font-size:30px;font-weight:700;color:{BRAND};\">{d}</td>"
        + ('<td width="8" style="width:8px;font-size:0;line-height:0;">&nbsp;</td>' if i < len(code) - 1 else "")
        for i, d in enumerate(code)
    )
    return f"""\
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 18px 0;">
            <tr><td align="center" style="background-color:#f4f6fd;border-radius:16px;padding:22px 10px 24px 10px;">
              <div style="{FONT}font-size:11.5px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:{MUTED};margin-bottom:14px;">Your verification code</div>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>{digits}</tr></table>
            </td></tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td valign="top" width="30" style="width:30px;padding:0 0 12px 0;font-size:17px;line-height:1.4;">&#9201;</td>
              <td valign="top" style="padding:0 0 12px 0;{FONT}font-size:14px;line-height:1.6;color:{BODY};">Valid for <strong style="color:{INK};">{minutes} minutes</strong>, and can be used once.</td>
            </tr>
            <tr>
              <td valign="top" width="30" style="width:30px;padding:0 0 12px 0;font-size:17px;line-height:1.4;">&#128274;</td>
              <td valign="top" style="padding:0 0 12px 0;{FONT}font-size:14px;line-height:1.6;color:{BODY};">Never share this code. We will not ask for it by phone or message.</td>
            </tr>
          </table>"""


def _otp_html(app_name: str, name: str, code: str, minutes: int) -> str:
    app_name, name = html_lib.escape(app_name), html_lib.escape(name)
    content = f"""\
<p {P}>Hi <strong style="color:{INK};">{name}</strong>,</p>
          <p {P}>Thanks for registering with {app_name}. Enter this one-time code on the registration screen to finish creating your account.</p>
          {_code_panel(code, minutes)}"""
    footer = (
        f"You are receiving this email because this address was used to register for {app_name}. "
        "If that was not you, simply ignore it: no account is created without the code."
    )
    return _layout(
        app_name,
        f"Your verification code is {code}. It is valid for {minutes} minutes.",
        "Email verification",
        "&#128272;",
        "Verify your email in seconds",
        "One quick step and your account is ready.",
        content,
        footer,
    )


def send_otp(to: str, name: str, code: str, minutes: int) -> None:
    app_name = _setting("APP_NAME", "PDFMitro")
    text = (
        f"Hi {name},\n\n"
        f"Thanks for registering with {app_name}. Enter this one-time code on the registration "
        f"screen to finish creating your account:\n\n"
        f"    {code}\n\n"
        f"It is valid for {minutes} minutes and can be used once.\n"
        f"Never share this code. We will not ask for it by phone or message.\n\n"
        f"Thank you for choosing {app_name}. Questions? Just reply to this email.\n\n"
        f"You are receiving this email because this address was used to register for {app_name}. "
        f"If that was not you, simply ignore it: no account is created without the code.\n\n"
        f"{app_name} - by Oxbow Intellect\n"
    )
    send_mail(to, f"Your {app_name} verification code", text, _otp_html(app_name, name, code, minutes))


# What a new account can do, listed in the welcome email: (emoji, tint, title, detail)
WELCOME_POINTS = [
    ("&#9997;&#65039;", "#efeaff", "Save your signatures", "Upload a signature once and reuse it whenever you sign a PDF."),
    ("&#128196;", "#e3effd", "Sign PDFs", "Stamp your signature on every page, then move or resize it on any page."),
    ("&#9889;", "#e0f5ea", "Merge, compress and convert", "Join PDFs, make them smaller, or convert to and from PDF."),
]


def _welcome_html(app_name: str, name: str, email: str, app_url: str) -> str:
    app_name, name, email = html_lib.escape(app_name), html_lib.escape(name), html_lib.escape(email)
    points = "".join(
        f"""
            <tr>
              <td valign="top" width="58" style="width:58px;padding:0 0 14px 0;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                  <td align="center" width="44" height="44" style="width:44px;height:44px;background-color:{tint};border-radius:12px;font-size:20px;line-height:44px;">{emoji}</td>
                </tr></table>
              </td>
              <td valign="top" style="padding:1px 0 14px 0;{FONT}font-size:14px;line-height:1.55;color:{BODY};">
                <strong style="font-size:15px;color:{INK};">{title}</strong><br>{detail}
              </td>
            </tr>"""
        for emoji, tint, title, detail in WELCOME_POINTS
    )
    button = ""
    if app_url:
        url = html_lib.escape(app_url, quote=True)
        button = f"""
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:10px auto 8px auto;">
            <tr><td align="center" bgcolor="{ACCENT}" style="background-color:{ACCENT};border-radius:12px;">
              <a href="{url}" style="display:inline-block;padding:14px 32px;{FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">Open {app_name} &rarr;</a>
            </td></tr>
          </table>"""
    content = f"""\
<p {P}>Hi <strong style="color:{INK};">{name}</strong>,</p>
          <p {P}>Your email is verified and your {app_name} account is ready. You can now log in and use the platform.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 24px 0;">
            <tr><td style="background-color:#effaf3;border-left:4px solid #22a45d;border-radius:12px;padding:16px 18px;{FONT}">
              <div style="font-size:11.5px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#1b8a4e;margin-bottom:6px;">&#10003; Registration complete</div>
              <div style="font-size:14px;line-height:1.6;color:{BODY};">Log in with <strong style="color:{INK};">{email}</strong> and the password you chose.</div>
            </td></tr>
          </table>
          <p style="margin:0 0 16px 0;{FONT}font-size:17px;line-height:1.4;font-weight:800;color:{INK};">What you can do now</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{points}
          </table>{button}"""
    footer = (
        f"You are receiving this email because an account was created for this address on {app_name}. "
        "If you did not create it, reply to this email and we will look into it."
    )
    return _layout(
        app_name,
        f"Your {app_name} account is ready. You can now log in and use the platform.",
        "Account ready",
        "&#127881;",
        f"Welcome to {app_name}",
        "Your registration is complete. Let's get your documents moving.",
        content,
        footer,
    )


def send_welcome(to: str, name: str) -> None:
    """Tell a newly verified user their registration is complete."""
    app_name = _setting("APP_NAME", "PDFMitro")
    app_url = _setting("APP_URL")  # optional: adds an "Open ..." button and link
    points = "".join(f"  - {title}: {detail}\n" for _, _, title, detail in WELCOME_POINTS)
    text = (
        f"Hi {name},\n\n"
        f"Your email is verified and your {app_name} account is ready. "
        f"You can now log in and use the platform.\n\n"
        f"Log in with {to} and the password you chose.\n\n"
        f"What you can do now:\n{points}\n"
        + (f"Open {app_name}: {app_url}\n\n" if app_url else "")
        + f"Thank you for choosing {app_name}. Questions? Just reply to this email.\n\n"
        f"You are receiving this email because an account was created for this address on {app_name}. "
        f"If you did not create it, reply to this email and we will look into it.\n\n"
        f"{app_name} - by Oxbow Intellect\n"
    )
    send_mail(to, f"Welcome to {app_name}: your account is ready", text, _welcome_html(app_name, name, to, app_url))


def send_reset_code(to: str, name: str, code: str, minutes: int) -> None:
    """The code for choosing a new password."""
    app_name = _setting("APP_NAME", "PDFMitro")
    intro = f"We received a request to reset your {app_name} password. Enter this one-time code to choose a new one."
    why = "If you did not ask for this, ignore this email: your password stays the same."
    text = (
        f"Hi {name},\n\n{intro}\n\n    {code}\n\n"
        f"It is valid for {minutes} minutes and can be used once.\n"
        f"Never share this code. We will not ask for it by phone or message.\n\n"
        f"{why}\n\n{app_name} - by Oxbow Intellect\n"
    )
    app_html, name_html = html_lib.escape(app_name), html_lib.escape(name)
    html = _layout(
        app_html,
        f"Your password reset code is {code}. It is valid for {minutes} minutes.",
        "Password reset",
        "&#128273;",
        "Reset your password",
        "Use the code below to choose a new one.",
        f"""\
<p {P}>Hi <strong style="color:{INK};">{name_html}</strong>,</p>
          <p {P}>{html_lib.escape(intro)}</p>
          {_code_panel(code, minutes)}""",
        why,
    )
    send_mail(to, f"Your {app_name} password reset code", text, html)


def send_password_changed(to: str, name: str, when: str, device: str, ip: str) -> None:
    """Confirm a password change and say when and on what device it was made, so the owner notices one that was not theirs."""
    app_name = _setting("APP_NAME", "PDFMitro")
    details = [("Time", when), ("Device", device), ("IP address", ip or "Not available")]
    done = f"The password for your {app_name} account was changed. You can now log in with your new password."
    devices = "For your security, you have been logged out on all devices."
    warn = 'If you did not make this change, reset your password now with "Forgot password?" and reply to this email.'
    listed = "".join(f"  {label}: {value}\n" for label, value in details)
    text = f"Hi {name},\n\n{done}\n\n{listed}\n{devices}\n\n{warn}\n\n{app_name} - by Oxbow Intellect\n"
    app_html, name_html = html_lib.escape(app_name), html_lib.escape(name)
    rows = "".join(
        f"""
            <tr>
              <td valign="top" width="110" style="width:110px;padding:7px 0;{FONT}font-size:13px;line-height:1.5;color:{MUTED};">{label}</td>
              <td valign="top" style="padding:7px 0;{FONT}font-size:14px;line-height:1.5;font-weight:600;color:{INK};">{html_lib.escape(value)}</td>
            </tr>"""
        for label, value in details
    )
    html = _layout(
        app_html,
        f"Your {app_html} password was changed on {html_lib.escape(when)}.",
        "Security update",
        "&#9989;",
        "Your password was changed",
        "Your account is secured with your new password.",
        f"""\
<p {P}>Hi <strong style="color:{INK};">{name_html}</strong>,</p>
          <p {P}>{html_lib.escape(done)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 14px 0;">
            <tr><td style="background-color:#f4f6fd;border-radius:14px;padding:12px 18px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{rows}
              </table>
            </td></tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0;">
            <tr><td style="background-color:#effaf3;border-left:4px solid #22a45d;border-radius:12px;padding:16px 18px;{FONT}font-size:14px;line-height:1.6;color:{BODY};">{devices}</td></tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;">
            <tr><td style="background-color:#fff7e8;border-left:4px solid #f0a020;border-radius:12px;padding:16px 18px;{FONT}font-size:14px;line-height:1.6;color:{BODY};"><strong style="color:{INK};">Wasn&#39;t you?</strong><br>{html_lib.escape(warn)}</td></tr>
          </table>""",
        f"You are receiving this email because the password of your {app_html} account was changed.",
    )
    send_mail(to, f"Your {app_name} password was changed", text, html)
