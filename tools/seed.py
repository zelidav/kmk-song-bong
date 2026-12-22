"""
Turn the local content/ files into the JSON the data service reads, and
(optionally) load them into the bucket.

content/ is never committed. This script holds no data of its own.

  python tools/seed.py                       build into content/.seed/
  python tools/seed.py --upload BUCKET       build, then copy to gs://BUCKET
                                             (existing objects are left alone)
  python tools/seed.py --upload BUCKET --force agreement.json
                                             overwrite the named objects
"""
import argparse
import json
import os
import re
import subprocess
import sys
import uuid

import markdown

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "content")
OUT = os.path.join(CONTENT, ".seed")


def nid():
    return uuid.uuid4().hex[:8]


def read(name):
    with open(os.path.join(CONTENT, name), encoding="utf-8") as f:
        return f.read()


def sections(md):
    """{'_title': h1, '_intro': first paragraph, heading: [lines]}"""
    out, cur = {"_title": "", "_intro": ""}, None
    intro = []
    for line in md.splitlines():
        if line.startswith("# "):
            out["_title"] = line[2:].strip()
        elif line.startswith("## "):
            cur = line[3:].strip()
            out[cur] = []
        elif cur is None:
            if line.strip():
                intro.append(line.strip())
        else:
            out[cur].append(line)
    # the first intro line is the date and author stamp
    out["_intro"] = " ".join(intro[1:]) if len(intro) > 1 else ""
    return out


def checklist(lines):
    items = []
    for line in lines:
        m = re.match(r"- \[( |x)\] (.+)", line.strip())
        if m:
            items.append({"id": nid(), "text": m.group(2).strip(), "done": m.group(1) == "x", "by": "", "at": ""})
    return items


def table(lines):
    rows = []
    for line in lines:
        line = line.strip()
        if line.startswith("|"):
            cells = [c.strip() for c in line.strip("|").split("|")]
            if all(re.fullmatch(r":?-+:?", c) for c in cells):
                continue
            rows.append(cells)
    return {"columns": rows[0], "rows": rows[1:]} if rows else {"columns": [], "rows": []}


def prose(lines):
    return [l.strip() for l in lines if l.strip() and not l.strip().startswith(("|", "-"))]


def need(sec, name):
    if name not in sec:
        sys.exit("content is missing the section: " + name)
    return sec[name]


def build_shared():
    s = sections(read("shared-checklist.md"))
    return {
        "title": s["_title"],
        "intro": s["_intro"],
        "lists": [
            {"id": "needed", "title": "Needed from Kottonmouth Kings", "items": checklist(need(s, "Needed from Kottonmouth Kings"))},
            {"id": "doing", "title": "Jerome Baker is doing", "items": checklist(need(s, "Jerome Baker is doing"))},
            {"id": "done", "title": "Done", "items": checklist(need(s, "Done"))},
        ],
        "drop": dict(table(need(s, "The first drop")), title="The first drop"),
        "log": [],
        "updated_at": "",
    }


def build_internal():
    s = sections(read("internal-tracker.md"))
    t = table(need(s, "Tracker"))
    keys = [c.lower() for c in t["columns"]]
    tracker = []
    for r in t["rows"]:
        row = dict(zip(keys, r))
        tracker.append({"id": nid(), "area": row.get("area", ""), "item": row.get("item", ""),
                        "owner": row.get("owner", ""), "status": row.get("status", "Not started"), "by": "", "at": ""})
    numbers = need(s, "Numbers and links")
    return {
        "title": s["_title"],
        "intro": s["_intro"],
        "lists": [
            {"id": "next", "title": "Next up", "items": checklist(need(s, "Next up"))},
            {"id": "done", "title": "Done", "items": checklist(need(s, "Done"))},
        ],
        "tracker": tracker,
        "numbers": dict(table(numbers), title="Numbers", notes=prose(numbers)),
        "log": [],
        "updated_at": "",
    }


def build_agreement():
    md = read("agreement-sample-draft.md")
    lines = md.splitlines()
    title = lines[0][2:].strip() if lines and lines[0].startswith("# ") else "Agreement"
    body = "\n".join(lines[1:])
    body = re.sub(r"^- \[ \] ", "- \u2610 ", body, flags=re.M)
    body = re.sub(r"^- \[x\] ", "- \u2611 ", body, flags=re.M)
    html = markdown.markdown(body, extensions=["tables", "sane_lists"])
    return {"title": title, "html": html, "updated_at": ""}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--upload", metavar="BUCKET")
    ap.add_argument("--account", default="david@canismajorpartners.com")
    ap.add_argument("--project", default="jbd-glass")
    ap.add_argument("--force", nargs="*", default=[], metavar="OBJECT")
    a = ap.parse_args()

    docs = {
        "shared.json": build_shared(),
        "internal.json": build_internal(),
        "agreement.json": build_agreement(),
        "settings.json": {"agreement_released": False, "release_by": "", "release_at": "", "updated_at": ""},
    }
    os.makedirs(OUT, exist_ok=True)
    for name, doc in docs.items():
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
            json.dump(doc, f, indent=1)
    sh, it = docs["shared.json"], docs["internal.json"]
    print("built:", ", ".join("%s %d" % (l["id"], len(l["items"])) for l in sh["lists"]),
          "| drop rows", len(sh["drop"]["rows"]),
          "| internal", ", ".join("%s %d" % (l["id"], len(l["items"])) for l in it["lists"]),
          "| tracker rows", len(it["tracker"]),
          "| agreement html", len(docs["agreement.json"]["html"]), "chars")

    if a.upload:
        gcloud = "gcloud.cmd" if os.name == "nt" else "gcloud"
        for name in docs:
            cmd = [gcloud, "storage", "cp", os.path.join(OUT, name), "gs://%s/%s" % (a.upload, name),
                   "--account", a.account, "--project", a.project, "--content-type", "application/json",
                   "--cache-control", "no-store"]
            if name not in a.force:
                cmd.append("--no-clobber")
            r = subprocess.run(cmd, capture_output=True, text=True)
            print(name, "->", "ok" if r.returncode == 0 else "FAILED", (r.stderr or "").strip().splitlines()[-1:] )
            if r.returncode != 0:
                sys.exit(1)


if __name__ == "__main__":
    main()
