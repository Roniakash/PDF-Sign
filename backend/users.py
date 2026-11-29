"""
User accounts, kept in an Excel workbook (data/users.xlsx).

Sheet "users":            id | name | email | password_hash | created_at | phone
Sheet "password_changes": changed_at (Indian time) | email | name | device | ip_address

Passwords are never written to the sheet: only a salted scrypt hash is stored,
so opening the workbook does not reveal anyone's password.

Safe to run as several server processes at once: every change to the files in
data/ happens under a lock file that all of them share, and the workbook is
re-read only when it has actually changed on disk.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from filelock import FileLock, Timeout
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

USERS_FILE = DATA_DIR / "users.xlsx"
SECRET_FILE = DATA_DIR / "secret.key"
RESETS_FILE = DATA_DIR / "resets.json"  # password resets in progress
PENDING_FILE = DATA_DIR / "pending.json"  # registrations waiting for their email code

# New columns go at the end, so rows written by older versions still line up.
HEADERS = ["id", "name", "email", "password_hash", "created_at", "phone"]

# Neither pattern lets a value start with "=", which Excel would read as a formula.
NAME_RE = re.compile(r"^[A-Za-z][A-Za-z .'-]{0,59}$")
EMAIL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
PHONE_RE = re.compile(r"^\+?[0-9]{7,15}$")  # after spaces, dashes and brackets are removed
USER_ID_RE = re.compile(r"^[0-9a-f]{32}$")
MIN_PASSWORD, MAX_PASSWORD = 8, 128

TOKEN_TTL = 7 * 24 * 3600  # seconds a login stays valid

_lock = threading.RLock()  # one thread of this process at a time ...
_file_lock = FileLock(DATA_DIR / "users.lock", timeout=15)  # ... and one process at a time


class UserError(Exception):
    """A problem the user can fix; the message is shown to them."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


@contextmanager
def _exclusive():
    """Hold the data files: no other thread or server process touches them meanwhile."""
    with _lock:
        try:
            with _file_lock:
                yield
        except Timeout:
            raise UserError("The server is busy. Please try again in a moment.", status=503)


# ── Workbook ──────────────────────────────────────────────────────────────────
# The parsed workbook is kept in memory and reused until the file changes, so
# checking a login token on every request does not re-read the spreadsheet.
_rows_cache: tuple[tuple[int, int], list[dict]] | None = None


def _load_rows() -> list[dict]:
    global _rows_cache
    try:
        stat = USERS_FILE.stat()
    except FileNotFoundError:
        return []
    stamp = (stat.st_mtime_ns, stat.st_size)
    with _lock:
        if _rows_cache and _rows_cache[0] == stamp:
            return list(_rows_cache[1])
    with _exclusive():  # not while another process is replacing the file
        stat = USERS_FILE.stat()
        stamp = (stat.st_mtime_ns, stat.st_size)
        wb = load_workbook(USERS_FILE, read_only=True)
        try:
            rows = []
            for row in wb.worksheets[0].iter_rows(min_row=2, values_only=True):
                values = ["" if v is None else str(v) for v in row[: len(HEADERS)]]
                values += [""] * (len(HEADERS) - len(values))
                user = dict(zip(HEADERS, values))
                if user["id"] and user["email"]:
                    rows.append(user)
        finally:
            wb.close()
        _rows_cache = (stamp, rows)
        return list(rows)


LOG_SHEET = "password_changes"
LOG_HEADERS = ["changed_at", "email", "name", "device", "ip_address"]


def _load_log() -> list[list[str]]:
    """The password-change log rows (without the header)."""
    if not USERS_FILE.exists():
        return []
    wb = load_workbook(USERS_FILE, read_only=True)
    try:
        if LOG_SHEET not in wb.sheetnames:
            return []
        return [
            ["" if v is None else str(v) for v in row[: len(LOG_HEADERS)]]
            for row in wb[LOG_SHEET].iter_rows(min_row=2, values_only=True)
            if row and row[0]
        ]
    finally:
        wb.close()


def _save_rows(rows: list[dict], log: list[list[str]] | None = None) -> None:
    """Write the whole workbook: the accounts, and the password-change log (kept as it is unless given)."""
    if log is None:
        log = _load_log()
    wb = Workbook()
    ws = wb.worksheets[0]
    ws.title = "users"
    ws.append(HEADERS)
    for user in rows:
        ws.append([user[h] for h in HEADERS])
    for column, width in zip("ABCDEF", (36, 28, 34, 60, 24, 20)):
        ws.column_dimensions[column].width = width
    log_ws = wb.create_sheet(LOG_SHEET)
    log_ws.append(LOG_HEADERS)
    for entry in log:
        log_ws.append(entry)
    for column, width in zip("ABCDE", (32, 34, 28, 28, 22)):
        log_ws.column_dimensions[column].width = width
    for sheet in (ws, log_ws):
        sheet.freeze_panes = "A2"
        for cell in sheet[1]:
            cell.font = Font(bold=True)
    # Write to a side file first so a crash never leaves a half-written workbook.
    tmp = USERS_FILE.with_suffix(".tmp.xlsx")
    try:
        wb.save(tmp)
        os.replace(tmp, USERS_FILE)
    except PermissionError:
        tmp.unlink(missing_ok=True)
        raise UserError(
            "The users file is open in another program (close users.xlsx in Excel) and try again.",
            status=503,
        )


def log_password_change(user: dict, when: str, device: str, ip: str) -> None:
    """Add a row to the "password_changes" sheet: when (Indian time), who, and on what device."""
    # Text that starts with "=" would be read by Excel as a formula
    entry = [str(v).lstrip("=+@ ") for v in (when, user["email"], user["name"], device, ip or "Not available")]
    with _exclusive():
        _save_rows(_load_rows(), _load_log() + [entry])


# ── Passwords ─────────────────────────────────────────────────────────────────
def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


def _check_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, _ = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = _hash_password(password, bytes.fromhex(salt_hex))
    except ValueError:
        return False
    return hmac.compare_digest(expected, stored)


def _require_strong(password: str) -> None:
    if not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
        raise UserError(f"Password must be {MIN_PASSWORD}-{MAX_PASSWORD} characters long.")
    if not (
        password[0].isalpha() and password[0].isupper()
        and any(ch.isdigit() for ch in password)
        and any(not ch.isalnum() for ch in password)
    ):
        raise UserError(
            "Password must start with a capital letter and include at least one number "
            "and one special character."
        )


def public(user: dict) -> dict:
    """The parts of a user record that are safe to send to the browser."""
    return {"id": user["id"], "name": user["name"], "email": user["email"], "phone": user["phone"]}


# ── Register: details -> emailed code -> account ─────────────────────────────
# A registration waits in data/pending.json until its email address is confirmed;
# nothing is written to the workbook before that. Being a file, it is shared by
# every server process and survives a restart.
OTP_MINUTES = 10         # how long a code stays valid
OTP_MAX_ATTEMPTS = 5     # wrong guesses before a new code is needed
OTP_RESEND_SECONDS = 60  # minimum gap between two emails to one address
MAX_PENDING = 2000


def _digest(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def _new_code() -> str:
    return f"{secrets.randbelow(10**6):06d}"


@contextmanager
def _pending_store(path: Path = PENDING_FILE):
    """
    Lock and load the waiting registrations (or password resets) (expired ones removed), and write
    them back afterwards if anything changed, including when an error is raised
    (a wrong guess must still count).
    """
    with _exclusive():
        try:
            waiting = json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError):
            waiting = {}
        before = json.dumps(waiting, sort_keys=True)
        now = time.time()
        for email in [e for e, p in waiting.items() if p["expires"] < now]:
            del waiting[email]
        try:
            yield waiting
        finally:
            after = json.dumps(waiting, sort_keys=True)
            if after != before:
                tmp = path.with_suffix(".tmp")
                tmp.write_text(after, encoding="utf-8")
                os.replace(tmp, path)


def _clean_phone(phone: str) -> str:
    return re.sub(r"[\s().-]", "", phone)


def _same_phone(a: str, b: str) -> bool:
    """
    Whether two phone numbers are the same one. A number written with and without
    its country code ("+91 98765 43210" and "98765 43210") counts as the same.
    """
    a, b = a.lstrip("+"), b.lstrip("+")
    if not a or not b:
        return False
    short, long = sorted((a, b), key=len)
    return a == b or (len(short) >= 10 and long.endswith(short))


EMAIL_TAKEN = "An account with this email already exists. Log in instead."
PHONE_TAKEN = "An account with this phone number already exists."


def taken(email: str = "", phone: str = "") -> dict:
    """Whether an account already uses this email / phone number (for checking the form as it is filled in)."""
    email = email.strip().lower()
    phone = _clean_phone(phone)
    rows = _load_rows()
    return {
        "email_taken": bool(email) and any(u["email"].lower() == email for u in rows),
        "phone_taken": any(_same_phone(phone, u["phone"]) for u in rows),
    }


def start_registration(name: str, email: str, phone: str, password: str) -> tuple[dict, str | None]:
    """
    Check the details and hold them until the email is verified.
    Returns (pending registration, code to email), where the code is None if
    one was emailed moments ago and is still the one to use.
    """
    name = " ".join(name.split())
    email = email.strip().lower()
    phone = _clean_phone(phone)
    if not NAME_RE.match(name):
        raise UserError("Enter your name using letters, spaces, . ' or - (up to 60 characters).")
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise UserError("Enter a valid email address.")
    if not PHONE_RE.match(phone):
        raise UserError("Enter a valid phone number: 7-15 digits, with an optional + country code.")
    _require_strong(password)

    password_hash = _hash_password(password)
    with _pending_store() as waiting:
        rows = _load_rows()
        if any(u["email"].lower() == email for u in rows):
            raise UserError(EMAIL_TAKEN, status=409)
        if any(_same_phone(phone, u["phone"]) for u in rows):
            raise UserError(PHONE_TAKEN, status=409)
        now = time.time()
        pending = waiting.get(email)
        if pending and now - pending["sent"] < OTP_RESEND_SECONDS:
            # Same person correcting their details: keep the code already in their inbox
            pending.update(name=name, phone=phone, password_hash=password_hash)
            return pending, None
        if len(waiting) >= MAX_PENDING:
            raise UserError("Too many registrations in progress. Try again in a few minutes.", status=503)
        code = _new_code()
        pending = {
            "name": name,
            "email": email,
            "phone": phone,
            "password_hash": password_hash,
            "code": _digest(code),
            "expires": now + OTP_MINUTES * 60,
            "attempts": 0,
            "sent": now,
        }
        waiting[email] = pending
        return pending, code


def new_code(email: str) -> tuple[dict, str]:
    """A fresh code for a registration that is waiting (for "resend")."""
    email = email.strip().lower()
    with _pending_store() as waiting:
        pending = waiting.get(email)
        if pending is None:
            raise UserError("This registration has expired. Fill in the form again.", status=410)
        now = time.time()
        wait = int(OTP_RESEND_SECONDS - (now - pending["sent"]))
        if wait > 0:
            raise UserError(f"Wait {wait} seconds before asking for another code.", status=429)
        code = _new_code()
        pending.update(code=_digest(code), expires=now + OTP_MINUTES * 60, attempts=0, sent=now)
        return pending, code


def cancel_registration(email: str) -> None:
    """Forget a waiting registration (its email could not be sent)."""
    with _pending_store() as waiting:
        waiting.pop(email.strip().lower(), None)


def finish_registration(email: str, code: str) -> dict:
    """Check the emailed code and, if it is right, create the account."""
    email = email.strip().lower()
    code = "".join(code.split())
    with _pending_store() as waiting:
        pending = waiting.get(email)
        if pending is None:
            raise UserError("This code has expired. Register again to get a new one.", status=410)
        if pending["attempts"] >= OTP_MAX_ATTEMPTS:
            raise UserError("Too many wrong attempts. Ask for a new code.", status=429)
        if not hmac.compare_digest(pending["code"], _digest(code)):
            pending["attempts"] += 1
            left = OTP_MAX_ATTEMPTS - pending["attempts"]
            if left == 0:
                raise UserError("Too many wrong attempts. Ask for a new code.", status=429)
            raise UserError(f"That code is not correct. {left} attempt{'s' if left != 1 else ''} left.")

        rows = _load_rows()
        # Someone else may have finished registering with the same details in the meantime
        if any(u["email"].lower() == email for u in rows):
            del waiting[email]
            raise UserError(EMAIL_TAKEN, status=409)
        if any(_same_phone(pending["phone"], u["phone"]) for u in rows):
            del waiting[email]
            raise UserError(PHONE_TAKEN, status=409)
        user = {
            "id": uuid.uuid4().hex,
            "name": pending["name"],
            "email": email,
            "password_hash": pending["password_hash"],
            "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
            "phone": pending["phone"],
        }
        rows.append(user)
        _save_rows(rows)  # if this fails (file open in Excel) the code stays usable
        del waiting[email]
    return user


# ── Forgotten password: email -> emailed code -> new password ────────────────
# Unknown addresses go through exactly the same steps (nothing is emailed), so
# these answers do not reveal who has an account.
RESET_WINDOW = 3600  # codes per address are counted over this many seconds
RESET_MAX_CODES = 5  # ... and limited to this many, which also limits guessing


def start_reset(email: str) -> tuple[dict | None, str | None]:
    """Issue a reset code. Returns (user, code) to email, or (None, None) for an unknown address."""
    email = email.strip().lower()
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise UserError("Enter a valid email address.")
    user = next((u for u in _load_rows() if u["email"].lower() == email), None)
    with _pending_store(RESETS_FILE) as resets:
        now = time.time()
        entry: dict | None = resets.get(email)
        if entry is None:
            if len(resets) >= MAX_PENDING:
                # Make room by dropping the oldest address that has no account
                unknown = [e for e, r in resets.items() if not r["known"]]
                if not unknown:
                    raise UserError("Too many requests right now. Try again in a few minutes.", status=503)
                del resets[min(unknown, key=lambda e: resets[e]["sent"])]
            entry = {"expires": now + RESET_WINDOW, "codes": 0, "sent": 0}
        wait = OTP_RESEND_SECONDS - (now - entry["sent"])
        if wait > 0:
            raise UserError(f"Wait {int(wait) + 1} seconds before asking for another code.", status=429)
        if entry["codes"] >= RESET_MAX_CODES:
            raise UserError("Too many codes requested for this email. Try again in an hour.", status=429)
        code = _new_code()
        entry = {
            **entry, "known": user is not None, "code": _digest(code), "code_expires": now + OTP_MINUTES * 60,
            "attempts": 0, "sent": now, "codes": entry["codes"] + 1, "ticket": None,
        }
        # The entry must outlive its newest code
        entry["expires"] = max(entry["expires"], entry["code_expires"])
        resets[email] = entry
    return (user, code) if user else (None, None)


def verify_reset(email: str, code: str) -> str:
    """Check the emailed code (which is then used up) and return the ticket that allows one password change."""
    email = email.strip().lower()
    code = "".join(code.split())
    with _pending_store(RESETS_FILE) as resets:
        entry = resets.get(email)
        now = time.time()
        if entry is None or not entry["code"] or entry["code_expires"] < now:
            raise UserError("This code has expired. Ask for a new one.", status=410)
        if entry["attempts"] >= OTP_MAX_ATTEMPTS:
            raise UserError("Too many wrong attempts. Ask for a new code.", status=429)
        if not entry["known"] or not hmac.compare_digest(entry["code"], _digest(code)):
            entry["attempts"] += 1
            left = OTP_MAX_ATTEMPTS - entry["attempts"]
            if left == 0:
                raise UserError("Too many wrong attempts. Ask for a new code.", status=429)
            raise UserError(f"That code is not correct. {left} attempt{'s' if left != 1 else ''} left.")
        ticket = secrets.token_urlsafe(32)
        entry.update(code=None, ticket=_digest(ticket), ticket_expires=now + OTP_MINUTES * 60)
        entry["expires"] = max(entry["expires"], entry["ticket_expires"])
        return ticket


def finish_reset(email: str, ticket: str, password: str) -> dict:
    """Set the new password. Logins made with the old one stop working (see _sign)."""
    email = email.strip().lower()
    _require_strong(password)
    expired = UserError("This password reset has expired. Start again.", status=410)
    with _pending_store(RESETS_FILE) as resets:
        entry = resets.get(email)
        if (
            entry is None or not entry["ticket"] or entry["ticket_expires"] < time.time()
            or not hmac.compare_digest(entry["ticket"], _digest(ticket))
        ):
            raise expired
        # Copies: the cached rows are shared with other requests
        rows = [dict(u) for u in _load_rows()]
        user = next((u for u in rows if u["email"].lower() == email), None)
        if user is None:
            raise expired
        user["password_hash"] = _hash_password(password)
        _save_rows(rows)  # if this fails (file open in Excel) the ticket stays usable
        entry["ticket"] = None
    return user


def authenticate(email: str, password: str) -> dict:
    email = email.strip().lower()
    user = next((u for u in _load_rows() if u["email"].lower() == email), None)
    # Hash even when the email is unknown, so both cases take the same time.
    stored = user["password_hash"] if user else _hash_password("x")
    if len(password) > MAX_PASSWORD or not _check_password(password, stored) or user is None:
        raise UserError("Incorrect email or password.", status=401)
    return user


def get_user(user_id: str) -> dict | None:
    if not USER_ID_RE.match(user_id):
        return None
    return next((u for u in _load_rows() if u["id"] == user_id), None)


# ── Login tokens: "<user id>.<expiry>.<signature>" ────────────────────────────
_secret_cache: bytes | None = None


def _secret() -> bytes:
    """The key that signs login tokens: AUTH_SECRET, or one generated once and shared by all processes."""
    global _secret_cache
    if _secret_cache is None:
        env = os.environ.get("AUTH_SECRET")
        if env:
            _secret_cache = env.encode()
        else:
            with _exclusive():
                if not SECRET_FILE.exists():
                    SECRET_FILE.write_bytes(secrets.token_bytes(32))
                _secret_cache = SECRET_FILE.read_bytes()
    return _secret_cache


def _sign(payload: str, user: dict) -> str:
    # The password hash is part of what is signed, so changing the password
    # makes every earlier login invalid.
    message = f"{payload}.{user['password_hash']}"
    mac = hmac.new(_secret(), message.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac).decode().rstrip("=")


def make_token(user: dict) -> str:
    payload = f"{user['id']}.{int(time.time()) + TOKEN_TTL}"
    return f"{payload}.{_sign(payload, user)}"


def user_from_token(token: str) -> dict | None:
    """The user a token belongs to, or None if it is forged, expired, older than a password change, or orphaned."""
    try:
        user_id, expiry, signature = token.split(".")
        if int(expiry) < time.time():
            return None
    except ValueError:
        return None
    user = get_user(user_id)
    if user is None:
        return None
    expected = _sign(f"{user_id}.{expiry}", user)
    return user if hmac.compare_digest(signature.encode(), expected.encode()) else None
