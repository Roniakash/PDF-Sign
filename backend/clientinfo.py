"""
Who made a request, for security emails and the password-change log:
the time in India, the caller's IP address and device.
"""
import ipaddress
import re
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30), "IST")  # India has no daylight saving


def now_ist() -> str:
    """The current time in India, e.g. "29 November 2026, 12:50 PM IST"."""
    return datetime.now(IST).strftime("%d %B %Y, %I:%M %p IST")


def _parse_ip(value: str | None) -> str:
    try:
        return str(ipaddress.ip_address((value or "").strip()))
    except ValueError:
        return ""


def _is_public(ip: str) -> bool:
    return bool(ip) and ipaddress.ip_address(ip).is_global


def client_ip(peer: str | None, headers) -> str:
    """
    The caller's IP address. Behind our own nginx (a private address) the real
    caller is in the headers nginx sets; a direct caller cannot fake those.
    """
    peer_ip = _parse_ip(peer)
    if peer_ip and not _is_public(peer_ip):
        forwarded = _parse_ip(headers.get("x-real-ip")) or _parse_ip((headers.get("x-forwarded-for") or "").split(",")[0])
        if forwarded:
            return forwarded
    return peer_ip


_BROWSERS = (("Edg", "Edge"), ("OPR", "Opera"), ("SamsungBrowser", "Samsung Internet"), ("Firefox", "Firefox"),
             ("FxiOS", "Firefox"), ("CriOS", "Chrome"), ("Chrome", "Chrome"), ("Safari", "Safari"))
_SYSTEMS = (("Windows", "Windows"), ("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"),
            ("Mac OS X", "Mac"), ("CrOS", "Chromebook"), ("Linux", "Linux"))


def device_name(user_agent: str | None) -> str:
    """A short description of the browser and device, e.g. "Chrome on Windows"."""
    agent = user_agent or ""
    browser = next((name for token, name in _BROWSERS if re.search(rf"\b{token}/", agent)), "")
    system = next((name for token, name in _SYSTEMS if token in agent), "")
    if browser and system:
        return f"{browser} on {system}"
    return browser or system or "Unknown device"
