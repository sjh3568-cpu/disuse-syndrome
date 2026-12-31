#!/usr/bin/env python3
"""퀴즈 창구의 비밀 칸 채우기 — 값은 화면에 찍지 않는다.
  python3 server/set-secrets.py          새 창고 열쇠를 붙여넣기(숨김) → 응답이 읽히는지 확인 → 창구에 넣기 → 창구로 다시 확인 → 옛 열쇠가 막혔는지 확인
창고 번호·관리자 비밀번호·지금 열쇠는 ~/.local/share/disuse-quiz/secrets.json(이 PC만, 나만 읽기)에 둔다."""
import getpass, json, os, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); KEEP = os.path.expanduser("~/.local/share/disuse-quiz/secrets.json")
API = "https://disuse-quiz.sjh3568.workers.dev"


def get(url, head):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", **head}), timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, None


def store(d, key):
    code, r = get("https://api.jsonbin.io/v3/b/%s/latest" % d["STORE_ID"], {"X-Master-Key": key})
    return code, len(r["record"]) if code == 200 else 0


def put(name, value):
    env = {**os.environ, "PATH": os.path.expanduser("~/.nvm/versions/node/v24.18.0/bin:") + os.environ["PATH"]}
    r = subprocess.run(["npx", "--yes", "wrangler@4.163.0", "secret", "put", name], cwd=HERE, env=env, input=value, text=True, capture_output=True)
    if r.returncode:
        sys.exit("창구에 넣지 못했습니다(%s) — 위드에게 알려 주세요" % name)


def save(d):
    f = os.open(KEEP + ".new", os.O_CREAT | os.O_TRUNC | os.O_WRONLY, 0o600)
    with os.fdopen(f, "w") as h:
        json.dump(d, h)
    os.replace(KEEP + ".new", KEEP)


def main():
    d = json.load(open(KEEP)); old = d["STORE_KEY"]
    new = getpass.getpass("새 창고 열쇠를 붙여넣고 Enter (화면에는 안 보입니다): ").strip()
    if not new or new == old:
        sys.exit("새 열쇠가 아닙니다. 아무것도 바꾸지 않았습니다.")
    code, n = store(d, new)
    if code != 200:
        sys.exit("이 열쇠로는 창고가 안 열립니다(%d). 아무것도 바꾸지 않았습니다." % code)
    put("STORE_KEY", new); save({**d, "STORE_KEY": new})
    for _ in range(10):
        time.sleep(3)
        code, r = get(API + "/admin", {"Authorization": "Bearer " + urllib.parse.quote(d["ADMIN_PW"], safe="")})
        if code == 200:
            break
    print("창구로 응답 보기: %s (%d건)" % ("됨" if code == 200 else "안 됨(%d)" % code, len(r["rows"]) if r else 0))
    was = store(d, old)[0]
    print("옛 열쇠: %s" % ("막힘 — 끝났습니다" if was in (401, 403) else "아직 열림 — 창고 사이트에서 열쇠를 새로 만들었는지 확인해 주세요" if was == 200 else "확인 못 함(%d) — 위드에게 말씀해 주세요" % was))


if __name__ == "__main__":
    main()
