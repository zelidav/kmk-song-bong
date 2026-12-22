"""
Song Bong partner site: gated data service.

The static shell (GitHub Pages, public repo) carries no checklist, tracker or
agreement data. Everything gated lives as JSON in a GCS bucket and is served
here, behind one of two keys:

  PARTNER_KEY  Kottonmouth Kings side. Opens the shared checklist, and the
               agreement only after the team releases it.
  TEAM_KEY     Jerome Baker side. Opens everything the partner key opens,
               plus the internal tracker and the agreement.

A request with no key, or a wrong one, gets an empty 401. A partner key on a
team route gets an empty 403.

Routes (X-Key header on all of them)
  GET  /check                 which role this key has
  GET  /shared                the shared checklist
  POST /shared/tick           tick or untick a shared item
  GET  /agreement             team always; partner only when released
  GET  /internal              team only: tracker, checklists, numbers
  POST /internal/tick         team only
  POST /internal/item         team only: add or reword a checklist item
  POST /internal/row          team only: add or edit a tracker row
  POST /internal/row/delete   team only
  POST /internal/release      team only: show or hide the agreement for partners

One route takes no key: POST /waitlist, the landing page's form. It only writes.
The inquiry is saved to leads.json first, then emailed to LEAD_TO. The list is
readable only with the team key, on /internal.
"""
import base64
import datetime
import hashlib
import hmac
import json
import os
import html
import ipaddress
import re
import time
import urllib.request
import uuid

import io

from flask import Flask, request, jsonify, make_response, send_file

app = Flask(__name__)

PARTNER_KEY = os.environ["PARTNER_KEY"]
TEAM_KEY = os.environ["TEAM_KEY"]
if min(len(PARTNER_KEY), len(TEAM_KEY)) < 20 or PARTNER_KEY == TEAM_KEY:
    raise SystemExit("PARTNER_KEY and TEAM_KEY must be two different keys of 20 characters or more.")
ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "https://kmk.cannacrypted.com").split(",") if o.strip()]
STATUSES = ["Not started", "In progress", "Waiting on KMK", "Done"]
INTERESTS = {"pipe": "The pipe", "beaker": "The beaker", "membership": "The membership", "all": "All of it"}
LEAD_TO = [a.strip() for a in os.environ.get("LEAD_TO", "").split(",") if a.strip()]
LEAD_FROM = os.environ.get("LEAD_FROM", "Song Bong <songbong@cannacrypted.com>")
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
LOG_MAX = 100


# ── storage: one JSON object per document, written with a generation check ──
class GcsStore:
    def __init__(self, bucket):
        from google.cloud import storage
        self.bucket = storage.Client().bucket(bucket)

    def get(self, name):
        blob = self.bucket.get_blob(name)
        if blob is None:
            return None, 0
        return json.loads(blob.download_as_text()), blob.generation

    def raw(self, name):
        blob = self.bucket.get_blob(name)
        return None if blob is None else blob.download_as_bytes()

    def put(self, name, data, gen):
        from google.api_core.exceptions import PreconditionFailed
        try:
            self.bucket.blob(name).upload_from_string(
                json.dumps(data, indent=1), content_type="application/json", if_generation_match=gen)
            return True
        except PreconditionFailed:
            return False


class LocalStore:
    """Development only: the same documents as files in a folder."""

    def __init__(self, folder):
        self.folder = folder

    def raw(self, name):
        path = os.path.join(self.folder, name)
        return open(path, "rb").read() if os.path.exists(path) else None

    def get(self, name):
        path = os.path.join(self.folder, name)
        if not os.path.exists(path):
            return None, 0
        with open(path, encoding="utf-8") as f:
            return json.load(f), int(os.path.getmtime(path) * 1000)

    def put(self, name, data, gen):
        with open(os.path.join(self.folder, name), "w", encoding="utf-8") as f:
            json.dump(data, f, indent=1)
        return True


store = LocalStore(os.environ["LOCAL_DIR"]) if os.environ.get("LOCAL_DIR") else GcsStore(os.environ["BUCKET"])


class Refused(Exception):
    def __init__(self, message, code=400):
        self.message, self.code = message, code


def mutate(name, change, create=None):
    """Read, change, write back. If someone else wrote in between, start again."""
    for _ in range(6):
        data, gen = store.get(name)
        if data is None:
            if create is None:
                raise Refused("Nothing has been loaded here yet.", 404)
            data = dict(create)
        change(data)
        data["updated_at"] = now()
        if store.put(name, data, gen):
            return data
        time.sleep(0.15)
    raise Refused("Busy. Try that again.", 503)


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_id():
    return uuid.uuid4().hex[:8]


# ── keys ──
_fails = {}


def _ip():
    # Cloud Run's front end appends the address it saw; anything left of that is the caller's own claim.
    return (request.headers.get("X-Forwarded-For", "").split(",")[-1].strip() or request.remote_addr or "")


def role():
    key = request.headers.get("X-Key", "").encode()
    if not key:
        return None
    ip = _ip()
    recent = [t for t in _fails.get(ip, []) if time.time() - t < 600]
    if len(recent) >= 20:
        return None
    if hmac.compare_digest(key, TEAM_KEY.encode()):
        return "team"
    if hmac.compare_digest(key, PARTNER_KEY.encode()):
        return "partner"
    recent.append(time.time())
    _fails[ip] = recent
    if len(_fails) > 5000:
        cutoff = time.time() - 600
        for k in [k for k, v in _fails.items() if not v or v[-1] < cutoff]:
            _fails.pop(k, None)
        for k in list(_fails)[:max(0, len(_fails) - 5000)]:     # still over the cap: drop the oldest
            _fails.pop(k, None)
    return None


def nothing(code):
    return make_response("", code)


def _norm(contact):
    c = " ".join(str(contact or "").split()).lower()
    return c if "@" in c else "".join(ch for ch in c if ch.isdigit())[-10:]


def _list(name):
    return {_norm(x) for x in os.environ.get(name, "").split(",") if x.strip()}


TEAM_ALLOW = _list("TEAM_ALLOW")                     # may open /internal (Jerome Baker side only)
PARTNER_ALLOW = _list("PARTNER_ALLOW") | TEAM_ALLOW   # may open the partner checklist
_PASS_SECRET = hmac.new(os.environ.get("TEAM_KEY", "").encode(), b"kmk-pass-v2", hashlib.sha256).digest()


def make_pass(contact, scope, days=30.0):
    body_ = base64.urlsafe_b64encode(json.dumps({"c": contact, "s": scope, "e": int(time.time() + days * 86400), "j": uuid.uuid4().hex[:16]}).encode()).decode().rstrip("=")
    return body_ + "." + hmac.new(_PASS_SECRET, body_.encode(), hashlib.sha256).hexdigest()


def read_pass(token):
    """A pass is what the sign-in box hands out. Returns (contact, scope) or None. Checked against the lists on every request."""
    try:
        body_, sig = str(token or "").split(".")
        if not hmac.compare_digest(sig, hmac.new(_PASS_SECRET, body_.encode(), hashlib.sha256).hexdigest()):
            return None
        d = json.loads(base64.urlsafe_b64decode(body_ + "=" * (-len(body_) % 4)))
        if d["e"] < time.time():
            return None
        allowed = TEAM_ALLOW if d["s"] in ("team", "team-link") else PARTNER_ALLOW
        return (d["c"], d["s"], d.get("j", "")) if _norm(d["c"]) in allowed else None
    except Exception:
        return None


def gate(*allowed):
    r = role()
    if r is None and not request.headers.get("X-Key"):
        p = read_pass(request.headers.get("X-Pass"))
        if p and p[1] != "team-link":               # an emailed link is only good for /exchange
            r = p[1]
            request.environ["kmk.contact"] = p[0]
    if r is None:
        return None, nothing(401)
    if r not in allowed:
        return None, nothing(403)
    return r, None


def body():
    d = request.get_json(silent=True)
    return d if isinstance(d, dict) else {}


PHONE_RE = re.compile(r"\+?[0-9(][0-9 ().-]{6,19}")


def contact_ok(value):
    return bool(EMAIL_RE.fullmatch(value) or (PHONE_RE.fullmatch(value) and 7 <= sum(c.isdigit() for c in value) <= 15))


def who(d):
    if request.environ.get("kmk.contact"):
        return request.environ["kmk.contact"]          # signed in with a pass: the name is not taken from the request
    name = " ".join(str(d.get("by") or "").split())[:80]
    if not name:
        raise Refused("Add your email or phone number first.")
    return name


def text(d, key, limit, required=False):
    v = " ".join(str(d.get(key) or "").split())[:limit]
    if required and not v:
        raise Refused("That can't be empty.")
    return v


def log(doc, by, r, what):
    doc.setdefault("log", []).insert(0, {"at": now(), "by": by, "role": r, "what": what})
    del doc["log"][LOG_MAX:]


def find_item(doc, list_id, item_id):
    for lst in doc.get("lists", []):
        if lst["id"] == list_id:
            for it in lst["items"]:
                if it["id"] == item_id:
                    return lst, it
    raise Refused("That item is gone. Reload the page.", 404)


def tick(doc_name, r):
    d = body()
    by = who(d)
    done = bool(d.get("done"))

    def change(doc):
        lst, it = find_item(doc, str(d.get("list")), str(d.get("id")))
        it["done"], it["by"], it["at"], it["role"] = done, by, now(), r
        log(doc, by, r, ("Ticked: " if done else "Unticked: ") + it["text"])

    return mutate(doc_name, change)


def released():
    settings, _ = store.get("settings.json")
    return bool((settings or {}).get("agreement_released"))


# ── plumbing ──
@app.before_request
def preflight():
    if request.method == "OPTIONS":
        return nothing(204)


@app.after_request
def headers(resp):
    origin = request.headers.get("Origin", "")
    if origin in ORIGINS:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Key, X-Pass"
        resp.headers["Access-Control-Max-Age"] = "86400"
    resp.headers["Vary"] = "Origin"
    if request.endpoint != "pub" or resp.status_code >= 400:
        resp.headers["Cache-Control"] = "no-store"
    resp.headers["X-Robots-Tag"] = "noindex, nofollow"
    return resp


@app.errorhandler(Refused)
def refused(e):
    return jsonify(ok=False, error=e.message), e.code


@app.errorhandler(404)
def not_found(_):
    return nothing(404)


@app.route("/")
def health():
    return nothing(204)


# ── the landing page's waitlist form: no key, write only ──
_sends = {}
_all_sends = []
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+")
MAX_EMAILS_PER_HOUR = 120   # every sender together, per instance. Past this, inquiries are still saved, the email notice is skipped
MAX_SAVES_PER_HOUR = 1000   # hard ceiling on stored inquiries per instance per hour
MAX_LEADS = 5000        # the list on /internal; past this, new ones are still kept, each in its own object


def _net(ip):
    """One home or phone connection is a whole IPv6 /64, so count it as one sender."""
    try:
        a = ipaddress.ip_address(ip)
        return str(ipaddress.ip_network("%s/64" % ip, strict=False)) if a.version == 6 else ip
    except ValueError:
        return ip


def _too_many(ip):
    t = time.time()
    key = _net(ip)
    hits = [x for x in _sends.get(key, []) if t - x < 600]
    if len(hits) >= 8:
        return True
    hits.append(t)
    _sends[key] = hits
    if len(_sends) > 5000:
        for k in [k for k, v in _sends.items() if not v or t - v[-1] >= 600]:
            _sends.pop(k, None)
        for k in list(_sends)[:max(0, len(_sends) - 5000)]:
            _sends.pop(k, None)
    return False


def _budget():
    """Counted only for inquiries that passed every check. Returns 'full', 'quiet' (save, no email) or 'ok'."""
    t = time.time()
    _all_sends[:] = [x for x in _all_sends if t - x < 3600]
    if len(_all_sends) >= MAX_SAVES_PER_HOUR:
        return "full"
    _all_sends.append(t)
    return "quiet" if len(_all_sends) > MAX_EMAILS_PER_HOUR else "ok"


def _email_lead(lead):
    """Tell the team. The inquiry is already saved, so a failure here loses a notice, not a lead."""
    if not (RESEND_API_KEY and LEAD_TO):
        print("[waitlist] lead %s saved; no email sent (RESEND_API_KEY or LEAD_TO unset)" % lead["id"])
        return False
    e = html.escape
    rows = "".join(
        '<tr><td style="padding:6px 16px 6px 0;font-size:11px;letter-spacing:.12em;text-transform:uppercase;'
        'color:#555;font-weight:bold;white-space:nowrap;vertical-align:top">%s</td>'
        '<td style="padding:6px 0;font-size:15px;color:#0a0a0a">%s</td></tr>' % (e(k), e(str(v)))
        for k, v in (("Name", lead["name"]), ("Email", lead["email"]), ("After", INTERESTS[lead["interest"]]),
                     ("21 or older", "Confirmed"), ("Campaign", lead["campaign"]), ("Page", lead["source_page"]),
                     ("Came from", lead["referrer"]), ("UTM", ", ".join("%s=%s" % kv for kv in lead["utm"].items())),
                     ("When", lead["at"])) if v)
    body = {
        "from": LEAD_FROM, "to": LEAD_TO, "reply_to": lead["email"],
        "subject": "Song Bong waitlist: %s (%s)" % (lead["name"] or lead["email"], INTERESTS[lead["interest"]]),
        "html": '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px">'
                '<p style="font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#DA2342;font-weight:bold;margin:0 0 4px">'
                'Song Bong waitlist</p><p style="font-size:22px;font-weight:bold;margin:0 0 12px">%s</p>'
                '<table cellpadding="0" cellspacing="0" border="0">%s</table>'
                '<p style="font-size:13px;color:#555;margin:16px 0 0">Reply to this email to write back to them. '
                'The full list is on kmk.cannacrypted.com/internal/.</p></div>' % (e(lead["name"] or lead["email"]), rows),
    }
    req = urllib.request.Request("https://api.resend.com/emails", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": "Bearer " + RESEND_API_KEY, "Content-Type": "application/json",
                                          "User-Agent": "Mozilla/5.0 (kmk-song-bong)"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 300
    except Exception as err:
        print("[waitlist] lead %s SAVED but the email failed: %s" % (lead["id"], err))
        return False


@app.route("/waitlist", methods=["POST"])
def waitlist():
    d = body()
    if str(d.get("_honey") or "").strip():
        return jsonify(ok=True)                      # a bot filled the hidden field: say thanks, keep nothing
    if _too_many(_ip()):
        raise Refused("That's a lot of sends. Give it a few minutes.", 429)
    email = text(d, "email", 160)
    if not EMAIL_RE.fullmatch(email):
        raise Refused("That email address does not look right.")
    if str(d.get("age_confirmed") or "").strip().lower() not in ("yes", "true", "1", "on"):
        raise Refused("You have to be 21 or older to join the list.")
    interest = str(d.get("interest") or "")
    if interest not in INTERESTS:
        raise Refused("Pick what you are after.")
    budget = _budget()
    if budget == "full":
        raise Refused("The list is very busy right now. Try again in a little while.", 429)
    lead = {
        "id": new_id(), "at": now(), "name": text(d, "name", 120), "email": email, "interest": interest,
        "age_confirmed": True, "campaign": text(d, "campaign", 80), "subject": text(d, "subject", 80),
        "lead_type": text(d, "lead_type", 20), "source_page": text(d, "source_page", 300),
        "referrer": text(d, "referrer", 300), "submitted_at": text(d, "submitted_at", 40),
        "utm": {k: text(d, k, 120) for k in ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term") if d.get(k)},
        "emailed": False,
    }
    listed = False
    for _ in range(6):
        doc, gen = store.get("leads.json")
        doc = doc or {"leads": []}
        if len(doc["leads"]) >= MAX_LEADS:
            break                                     # list is full: kept in its own object below
        doc["leads"].insert(0, lead)
        doc["updated_at"] = now()
        if store.put("leads.json", doc, gen):
            listed = True
            break
        time.sleep(0.15)
    if not listed:
        # Keep the inquiry in its own private object so it is not lost. Details stay out of the logs.
        try:
            kept = store.put("leads-failed-%s.json" % lead["id"], lead, 0)
        except Exception:
            kept = False
        print("[waitlist] lead %s not added to the list; %s" % (lead["id"], "kept as its own object" if kept else "NOT KEPT"))
        if not kept:
            raise Refused("That didn't go through. Try again, or email info@jeromebakerny.com.", 503)
    if budget == "quiet":
        print("[waitlist] lead %s saved; hourly email cap reached, no notice sent" % lead["id"])
    elif _email_lead(lead):
        def mark(doc):
            for x in doc["leads"]:
                if x["id"] == lead["id"]:
                    x["emailed"] = True
        try:
            mutate("leads.json", mark)
        except Refused:
            pass
    return jsonify(ok=True)


# ── both keys ──
@app.route("/check")
def check():
    r, no = gate("partner", "team")
    return no or jsonify(ok=True, role=r, contact=request.environ.get("kmk.contact", ""))


def shared_view(doc, r):
    mocks, _ = store.get("mockups.json")
    return jsonify(ok=True, role=r, doc=doc, agreement_released=released(), mockups=(mocks or {}).get("items", []))


_links = {}


def _link_allowed(to):
    """One sign-in email per address every 5 minutes, 20 an hour in all."""
    t = time.time()
    for k in [k for k, v in _links.items() if t - v > 3600]:
        _links.pop(k, None)
    if t - _links.get(to, 0) < 300 or len(_links) >= 20:
        return False
    _links[to] = t
    return True


def _email_link(to, token):
    if not _link_allowed(to):
        return
    if not RESEND_API_KEY:
        print("[enter] no RESEND_API_KEY; sign-in link not sent")
        return
    link = "https://kmk.cannacrypted.com/internal/#p=" + token
    msg = {"from": LEAD_FROM, "to": [to], "subject": "Your Song Bong sign-in link",
           "html": '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px"><p style="font-size:16px">Open the Song Bong internal tracker:</p>'
                   '<p><a href="%s" style="display:inline-block;background:#DA2342;color:#fff;font-weight:bold;padding:12px 20px;text-decoration:none">Open the tracker</a></p>'
                   '<p style="font-size:13px;color:#555">The link works for 30 minutes. Opening it signs this device in for 30 days. If you did not ask for it, ignore this email.</p></div>' % link}
    req = urllib.request.Request("https://api.resend.com/emails", data=json.dumps(msg).encode(), method="POST",
                                 headers={"Authorization": "Bearer " + RESEND_API_KEY, "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (kmk-song-bong)"})
    try:
        urllib.request.urlopen(req, timeout=15).close()
    except Exception as err:
        print("[enter] sign-in link not sent: %s" % err)


@app.route("/exchange", methods=["POST"])
def exchange():
    """Trade the short-lived emailed link for this device's 30-day pass."""
    p = read_pass(request.headers.get("X-Pass"))
    if not p or p[1] != "team-link" or not re.fullmatch(r"[0-9a-f]{16}", p[2]):
        return nothing(401)
    try:                                              # one use: the first exchange writes a marker, a second finds it there
        if not store.put("used-link-%s.json" % p[2], {"at": now()}, 0):
            return nothing(401)
    except Exception:
        return nothing(401)
    return jsonify(ok=True, token=make_pass(p[0], "team"), contact=p[0])


@app.route("/enter", methods=["POST"])
def enter():
    """The sign-in box. An email or phone number on the list gets a pass; every try is logged.
    The checklist pass is handed straight back. The internal pass is only ever emailed to the listed address."""
    d = body()
    contact = " ".join(str(d.get("contact") or "").split())[:80]
    page = "internal" if d.get("page") == "internal" else "progress"
    if not contact_ok(contact):
        raise Refused("Enter an email address or a phone number.")
    if _too_many(_ip()):
        raise Refused("Give it a few minutes and try again.", 429)
    key_ = _norm(contact)
    listed = key_ in (TEAM_ALLOW if page == "internal" else PARTNER_ALLOW)

    def add(doc):
        doc.setdefault("visits", []).insert(0, {"at": now(), "contact": contact, "page": page, "listed": listed})
        del doc["visits"][5000:]
    try:
        mutate("visitors.json", add, create={"visits": []})
    except Refused:
        print("[enter] a sign-in try was not logged")
    if page == "internal":
        if listed and "@" in key_:
            _email_link(key_, make_pass(key_, "team-link", days=30 / 1440))
        return jsonify(ok=True, sent=True)            # same answer either way, so the list cannot be probed
    if not listed:
        raise Refused("That email or number is not on the list. Ask David to add you.", 403)
    return jsonify(ok=True, token=make_pass(contact, "partner"))


_pub = {}


@app.route("/pub/<name>")
def pub(name):
    """Media for the open pages: short silent clips and product shots. No key.
    Only bucket objects named pub-<name> are reachable, so nothing else in the bucket can be asked for here."""
    m = re.fullmatch(r"[a-z0-9-]{1,60}\.(mp4|jpg|webp)", name)
    if not m:
        return ("", 404)
    data = _pub.get(name)
    if data is None:
        data = store.raw("pub-" + name)
        if data is None:
            return ("", 404)
        if len(_pub) < 40:
            _pub[name] = data
    kind = {"mp4": "video/mp4", "jpg": "image/jpeg", "webp": "image/webp"}[m.group(1)]
    return send_file(io.BytesIO(data), mimetype=kind, conditional=True, max_age=3600)   # conditional: Safari asks for byte ranges


@app.route("/mockup/<name>")
def mockup(name):
    """A mockup image, for either key. Only files named in mockups.json are served."""
    r, no = gate("partner", "team")
    if no:
        return no
    listed, _ = store.get("mockups.json")
    if not re.fullmatch(r"[a-z0-9-]{1,80}\.jpg", name) or name not in [m.get("file") for m in (listed or {}).get("items", [])]:
        return ("", 404)
    data = store.raw("mockup-" + name)
    if data is None:
        return ("", 404)
    return app.response_class(data, mimetype="image/jpeg")


@app.route("/shared")
def shared():
    r, no = gate("partner", "team")
    if no:
        return no
    doc, _ = store.get("shared.json")
    if doc is None:
        raise Refused("Nothing has been loaded here yet.", 404)
    return shared_view(doc, r)


@app.route("/shared/tick", methods=["POST"])
def shared_tick():
    r, no = gate("partner", "team")
    if no:
        return no
    return shared_view(tick("shared.json", r), r)


@app.route("/agreement")
def agreement():
    r, no = gate("partner", "team")
    if no:
        return no
    if r == "partner" and not released():
        return nothing(403)
    doc, _ = store.get("agreement.json")
    if doc is None:
        raise Refused("Nothing has been loaded here yet.", 404)
    return jsonify(ok=True, role=r, doc=doc)


# ── team key only ──
def internal_view(doc):
    settings, _ = store.get("settings.json")
    leads, _ = store.get("leads.json")
    return jsonify(ok=True, role="team", doc=doc, statuses=STATUSES, settings=settings or {},
                   leads=(leads or {}).get("leads", []),
                   visits=((store.get("visitors.json")[0]) or {}).get("visits", [])[:200])


@app.route("/internal")
def internal():
    _, no = gate("team")
    if no:
        return no
    doc, _ = store.get("internal.json")
    if doc is None:
        raise Refused("Nothing has been loaded here yet.", 404)
    return internal_view(doc)


@app.route("/internal/tick", methods=["POST"])
def internal_tick():
    _, no = gate("team")
    return no or internal_view(tick("internal.json", "team"))


@app.route("/internal/item", methods=["POST"])
def internal_item():
    _, no = gate("team")
    if no:
        return no
    d = body()
    by = who(d)
    words = text(d, "text", 300, required=True)

    def change(doc):
        if d.get("id"):
            _, it = find_item(doc, str(d.get("list")), str(d.get("id")))
            if it["text"] != words:
                log(doc, by, "team", "Reworded: " + it["text"] + " \u2192 " + words)
                it["text"] = words
            return
        for lst in doc.get("lists", []):
            if lst["id"] == str(d.get("list")):
                lst["items"].append({"id": new_id(), "text": words, "done": False, "by": by, "at": now(), "role": "team"})
                log(doc, by, "team", "Added to " + lst["title"] + ": " + words)
                return
        raise Refused("That list is gone. Reload the page.", 404)

    return internal_view(mutate("internal.json", change))


@app.route("/internal/row", methods=["POST"])
def internal_row():
    _, no = gate("team")
    if no:
        return no
    d = body()
    by = who(d)
    if "status" in d and d["status"] not in STATUSES:
        raise Refused("Unknown status.")

    def change(doc):
        rows = doc.setdefault("tracker", [])
        if d.get("id"):
            row = next((x for x in rows if x["id"] == str(d["id"])), None)
            if row is None:
                raise Refused("That row is gone. Reload the page.", 404)
            changed = []
            for key, limit in (("area", 40), ("item", 300), ("owner", 40)):
                if key in d:
                    v = text(d, key, limit, required=(key == "item"))
                    if v != row.get(key, ""):
                        changed.append(key + " to " + (v or "nobody"))
                        row[key] = v
            if "status" in d and d["status"] != row.get("status"):
                changed.append("status to " + d["status"])
                row["status"] = d["status"]
            if changed:
                row["by"], row["at"], row["role"] = by, now(), "team"
                log(doc, by, "team", row["item"] + ": " + ", ".join(changed))
            return
        row = {"id": new_id(), "area": text(d, "area", 40), "item": text(d, "item", 300, required=True),
               "owner": text(d, "owner", 40), "status": d.get("status") or STATUSES[0], "by": by, "at": now(), "role": "team"}
        rows.append(row)
        log(doc, by, "team", "Added row: " + row["item"])

    return internal_view(mutate("internal.json", change))


@app.route("/internal/row/delete", methods=["POST"])
def internal_row_delete():
    _, no = gate("team")
    if no:
        return no
    d = body()
    by = who(d)

    def change(doc):
        rows = doc.get("tracker", [])
        row = next((x for x in rows if x["id"] == str(d.get("id"))), None)
        if row is None:
            raise Refused("That row is gone. Reload the page.", 404)
        rows.remove(row)
        log(doc, by, "team", "Removed row: " + row["item"])

    return internal_view(mutate("internal.json", change))


@app.route("/internal/release", methods=["POST"])
def internal_release():
    _, no = gate("team")
    if no:
        return no
    d = body()
    by = who(d)
    on = bool(d.get("released"))

    def change(settings):
        settings["agreement_released"] = on
        settings["release_by"], settings["release_at"] = by, now()

    mutate("settings.json", change)

    def note(doc):
        log(doc, by, "team", "Agreement draft " + ("released to the partner view" if on else "hidden from the partner view"))

    return internal_view(mutate("internal.json", note))


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8080)))
