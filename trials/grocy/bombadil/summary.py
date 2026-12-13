# Summarize a Bombadil trace dumped with `bombadil trace --json`:
# distinct uncaught exceptions, console errors and HTTP errors, with first time (seconds from start) and URL.
#   python trials/grocy/bombadil/summary.py trace.jsonl [--hash]
# --hash counts screens by the URL's #route too (single-page apps such as field_plan switch screens there).
import json, re, sys, collections

HASH = "--hash" in sys.argv[2:]
def screen(url):
    path = re.sub(r"^https?://[^/]+", "", url).split("?")[0]
    route = url.split("#", 1)[1].split("/")[0] if HASH and "#" in url else ""
    return path.split("#")[0] + ("#" + route if route else "")

# The last line of a trace that hit the time limit is the unfinished action, without metadata: skip it.
rows = [json.loads(l) for l in open(sys.argv[1], encoding="utf-8") if l.startswith("{") and '"metadata"' in l]
t0 = rows[0]["metadata"]["timestamp"]
first = {}
pages = {}
count = collections.Counter()
names = collections.Counter()
for r in rows:
    m = r["metadata"]
    t = (m["timestamp"] - t0) / 1e6
    url = re.sub(r"^https?://[^/]+", "", m["state"]["url"])
    for s in m.get("snapshots", []):
        names[s["name"]] += 1
        v = s["value"]
        if s["name"] in ("uncaughtExceptions", "consoleErrorEntries", "unhandledPromiseRejections") and v:
            for e in v:
                if isinstance(e, dict):
                    st = (e.get("stackTrace") or [{}])[0]
                    where = f"{st.get('url', '').split('/')[-1]}:{st.get('line')}"
                    msg = e.get("args") or e.get("message") or e.get("text") or e.get("exception") or e
                    text = f"{json.dumps(msg, ensure_ascii=False)[:160]} @ {where}"
                else:
                    text = json.dumps(e, ensure_ascii=False)[:200]
                key = (s["name"], text)
                count[key] += 1
                first.setdefault(key, (round(t, 1), url))
                pages.setdefault(key, set()).add(url)
        if s["name"] == "responseStatus" and isinstance(v, int) and v >= 400:
            key = ("responseStatus", str(v))
            count[key] += 1
            first.setdefault(key, (round(t, 1), url))
    for v in m.get("violations") or []:
        key = ("violation", json.dumps(v, ensure_ascii=False)[:120])
        count[key] += 1
        first.setdefault(key, (round(t, 1), url))

print("states", len(rows), "seconds", round((rows[-1]["metadata"]["timestamp"] - t0) / 1e6))
print("snapshot names", sorted(names))
print("pages", len({screen(r["metadata"]["state"]["url"]) for r in rows}))
for key, n in sorted(count.items(), key=lambda kv: first[kv[0]][0]):
    if key[0] == "violation":
        continue
    print(f"{first[key][0]:>7}s {n:>4}x {key[0]} first {first[key][1]} pages {len(pages.get(key, [1]))} :: {key[1]}")
vio = collections.Counter(k[1][:60] for k in count if k[0] == "violation")
print("violation kinds", vio.most_common(8))
