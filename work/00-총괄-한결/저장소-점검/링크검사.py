"""저장소의 모든 .md 문서 링크가 열리는지 검사한다(읽기만 한다).

    python 링크검사.py <저장소 폴더> <결과.json> [--internal]

- 저장소 안 링크: 상대 경로 · 이 저장소 GitHub 주소(blob · tree · commit · issues · pull) · 제목 앵커(#...)
- 바깥 링크: HEAD → GET. 유튜브 동영상은 oEmbed 로, 유튜브 채널 · 핸들은 채널 화면을 직접 연다.
- `--internal` 을 붙이면 바깥 링크는 건너뛴다.
- 코드 블록 · `인라인 코드` 안의 주소는 세지 않는다.

> AI 작성 · 돌린 사람: 배*결 · Claude Code(Opus 5.5) · 2026-12-02 · #65
"""
import json
import re
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.stdout.reconfigure(encoding="utf-8")
REPO, OUT = sys.argv[1], sys.argv[2]
INTERNAL_ONLY = len(sys.argv) > 3 and sys.argv[3] == "--internal"
SELF = "iiankeum/T07-genai-project"


def git(*a):
    return subprocess.run(["git", "-C", REPO, *a], capture_output=True, text=True, encoding="utf-8").stdout


files = [f for f in git("ls-files", "-z").split("\0") if f]
tracked = set(files)
dirs = {"/".join(f.split("/")[:i]) for f in files for i in range(1, f.count("/") + 1)}
md_files = [f for f in files if f.lower().endswith(".md")]

FENCE = re.compile(r"^(\s*)(```|~~~)")
INLINE_CODE = re.compile(r"`+[^`]*`+")
MD_LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+(?:\([^)\s]*\)[^)\s>]*)*)>?(?:\s+[\"'][^\"']*[\"'])?\s*\)")
REF_DEF = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)")
HTML_ATTR = re.compile(r"(?:href|src)\s*=\s*[\"']([^\"']+)[\"']", re.I)
BARE = re.compile(r"(?<![\(\"'<=])\bhttps?://[^\s<>\)\]\|`\"']+")


def strip_code(lines):
    out, fence = [], None
    for ln in lines:
        m = FENCE.match(ln)
        if fence:
            if m and m.group(2) == fence:
                fence = None
            out.append("")
            continue
        if m:
            fence = m.group(2)
            out.append("")
            continue
        out.append(INLINE_CODE.sub(lambda x: " " * len(x.group(0)), ln))
    return out


def slug(h):
    h = re.sub(r"<[^>]+>", "", h)
    h = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", h)
    return re.sub(r"[^\w\- ]", "", h.strip().lower()).replace(" ", "-")


links, headings = [], {}
for f in md_files:
    try:
        text = open(f"{REPO}/{f}", encoding="utf-8").read()
    except (OSError, UnicodeDecodeError):
        continue
    clean = strip_code(text.split("\n"))
    seen, anchors = {}, set()
    for ln in clean:
        m = re.match(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$", ln)
        if m:
            s = slug(m.group(1))
            anchors.add(f"{s}-{seen[s]}" if s in seen else s)
            seen[s] = seen.get(s, -1) + 1
    anchors |= {a.lower() for a in re.findall(r"<a\s+(?:name|id)=[\"']([^\"']+)[\"']", text)}
    headings[f] = anchors
    for i, ln in enumerate(clean, 1):
        found = [m.group(1) for m in MD_LINK.finditer(ln)]
        m = REF_DEF.match(ln)
        if m:
            found.append(m.group(1))
        found += HTML_ATTR.findall(ln)
        rest = HTML_ATTR.sub(" ", MD_LINK.sub(" ", ln))
        found += [u.rstrip(".,;:!?」』)·*_~") for u in BARE.findall(rest)]
        links += [(f, i, t) for t in found]

issue_numbers = set()
out = subprocess.run(["gh", "api", "--paginate", f"repos/{SELF}/issues?state=all&per_page=100", "--jq", ".[].number"],
                     capture_output=True, text=True).stdout
issue_numbers = {int(x) for x in out.split() if x.isdigit()}

_ref = {}


def ref_has(ref, path):
    if (ref, path) not in _ref:
        spec = (lambda r: f"{r}:{path}") if path else (lambda r: f"{r}^{{commit}}")
        _ref[(ref, path)] = any(
            subprocess.run(["git", "-C", REPO, "cat-file", "-e", spec(r)], capture_output=True).returncode == 0
            for r in (ref, f"origin/{ref}"))
    return _ref[(ref, path)]


def anchor_problem(path, anchor):
    a = urllib.parse.unquote(anchor).lower()
    if not a or not path.lower().endswith(".md") or re.match(r"^l\d+", a) or path not in headings:
        return None
    return None if a in headings[path] else f"앵커 없음 #{anchor}"


problems, ext = [], {}
for f, line, t in links:
    t = t.strip()
    if t.startswith(("mailto:", "tel:", "data:", "javascript:")):
        continue
    if t.startswith("#"):
        p = anchor_problem(f, t[1:])
        if p:
            problems.append({"file": f, "line": line, "link": t, "problem": p})
        continue
    if re.match(r"^[a-z][a-z0-9+.-]*://", t, re.I):
        sp = urllib.parse.urlsplit(t)
        path = urllib.parse.unquote(sp.path)
        if sp.netloc.lower() == "github.com" and path.lower().startswith(f"/{SELF.lower()}/"):
            parts = path[len(SELF) + 2:].split("/")
            kind = parts[0]
            if kind in ("blob", "tree", "raw") and len(parts) >= 2:
                for k in range(len(parts) - 1, 0, -1):
                    ref, sub = "/".join(parts[1:k + 1]), "/".join(parts[k + 1:]).rstrip("/")
                    if ref_has(ref, sub):
                        p = anchor_problem(sub, sp.fragment) if (sp.fragment and ref == "main") else None
                        if p:
                            problems.append({"file": f, "line": line, "link": t, "problem": p})
                        break
                else:
                    problems.append({"file": f, "line": line, "link": t, "problem": "그 가지에 파일이 없음"})
                continue
            if kind == "commit" and len(parts) >= 2:
                if not ref_has(parts[1], ""):
                    problems.append({"file": f, "line": line, "link": t, "problem": "커밋을 못 찾음"})
                continue
            if kind in ("issues", "pull") and len(parts) >= 2 and parts[1].isdigit():
                if issue_numbers and int(parts[1]) not in issue_numbers:
                    problems.append({"file": f, "line": line, "link": t, "problem": "이슈 · PR 번호 없음"})
                continue
        ext.setdefault(t.split("#")[0], []).append((f, line))
        continue
    target, _, frag = t.partition("#")
    target = urllib.parse.unquote(target.split("?", 1)[0])
    if not target:
        continue
    stack = [] if target.startswith("/") else (f.rsplit("/", 1)[0].split("/") if "/" in f else [])
    for seg in target.split("/"):
        if seg in ("", "."):
            continue
        if seg == ".." and stack and stack[-1] != "..":
            stack.pop()
        else:
            stack.append(seg)
    resolved = "/".join(stack)
    if resolved in tracked or resolved in dirs or resolved == "":
        p = anchor_problem(resolved, frag) if frag else None
        if p:
            problems.append({"file": f, "line": line, "link": t, "problem": p})
    else:
        problems.append({"file": f, "line": line, "link": t, "problem": f"파일 없음 → {resolved}"})

CTX = ssl.create_default_context()
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"


def encode(url):
    sp = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((sp.scheme, sp.netloc,
                                    urllib.parse.quote(sp.path, safe="/%:@!$&'()*+,;=-._~"),
                                    urllib.parse.quote(sp.query, safe="=&%/:+,;-._~"), ""))


def fetch(url):
    host = urllib.parse.urlsplit(url).netloc.lower()
    target = encode(url)
    if ("youtube.com" in host or "youtu.be" in host) and not re.search(r"youtube\.com/(channel/|@|c/|user/)", url):
        target = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(url, safe="")
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(target, method=method, headers={"User-Agent": UA, "Accept-Language": "ko,en"})
            with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if method == "HEAD":
                continue
            return e.code
        except Exception as e:  # noqa: BLE001 — 어떤 오류든 결과로 남긴다
            if method == "HEAD":
                continue
            return f"ERR {type(e).__name__}"
    return "ERR"


statuses = {}
if not INTERNAL_ONLY:
    with ThreadPoolExecutor(12) as ex:
        statuses = dict(zip(ext, ex.map(fetch, list(ext))))
ext_bad = [{"url": u, "status": s, "where": ext[u][:6], "count": len(ext[u])}
           for u, s in statuses.items() if not (isinstance(s, int) and 200 <= s < 400)]

json.dump({"md_files": len(md_files), "links": len(links), "external_unique": len(ext),
           "internal_problems": problems, "external_problems": sorted(ext_bad, key=lambda x: str(x["status"]))},
          open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"문서 {len(md_files)} · 링크 {len(links)} · 바깥 주소 {len(ext)} · 안쪽 문제 {len(problems)} · 바깥 문제 {len(ext_bad)}")
