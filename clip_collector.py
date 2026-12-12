import os, json, time, sys, requests
from datetime import datetime, timedelta, timezone

BASE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(BASE, "config.json"), "r", encoding="utf-8") as f:
    CONFIG = json.load(f)

CHANNEL_ID = CONFIG["channelId"]
PAGE_SIZE = 50
SPIN = "|/-\\"
REFRESH = 150  # 이미 저장된 클립을 이 개수만큼 만날 때까지 계속 읽으며 조회수 등을 갱신
DATA = os.path.join(BASE, "data")
OUT = os.path.join(DATA, "clip.json")
STATE = os.path.join(DATA, "clip_state.json")
API = f"https://api.chzzk.naver.com/service/v1/channels/{CHANNEL_ID}/clips"
HEAD = {"User-Agent": "Mozilla/5.0", "Referer": "https://chzzk.naver.com/", "Origin": "https://chzzk.naver.com"}


def get(cursor=None):
    p = {"filterType": "ALL", "orderType": "RECENT", "page": 0, "size": PAGE_SIZE}
    if cursor:
        p["clipUID"] = cursor.get("clipUID")
        p["readCount"] = cursor.get("readCount")
    for attempt in range(3):  # 일시적 오류는 재시도
        try:
            r = requests.get(API, headers=HEAD, params=p, timeout=20)
            if r.status_code == 200:
                return r.json()["content"]
            print(f"\nAPI 오류 {r.status_code} (시도 {attempt + 1}/3)")
        except requests.RequestException as e:
            print(f"\n네트워크 오류: {e} (시도 {attempt + 1}/3)")
        time.sleep(2 * (attempt + 1))
    raise RuntimeError("클립 API 호출 실패")


# 주의: 대문(index.html)이 이 JSON의 title/views/date/url/thumbnail 필드를 직접 읽음. 필드명 변경 금지.
def parse(v):
    cid, vid = v.get("clipUID"), v.get("videoId")
    return {
        "id": cid,
        "title": v.get("clipTitle"),
        "category": v.get("clipCategory"),
        "categoryType": v.get("categoryType"),
        "date": v.get("createdDate"),
        "duration": v.get("duration"),
        "views": v.get("readCount"),
        "thumbnail": v.get("thumbnailImageUrl"),
        "url": f"https://chzzk.naver.com/clips/{cid}",
        "vodUrl": f"https://chzzk.naver.com/video/{vid}" if vid else None,
    }


def load(path):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def write_json(path, obj):
    """임시 파일에 쓴 뒤 교체 — 중간에 끊겨도 기존 데이터가 깨지지 않음"""
    os.makedirs(DATA, exist_ok=True)
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):  # 실패 시 임시 파일이 저장소에 커밋되지 않도록 정리
            os.remove(tmp)


FULL_DAYS = 7  # 이 주기마다 전체를 다시 읽어 삭제된 클립을 정리


def main():
    print("유니코 클립 업데이트")
    clips = {c["id"]: c for c in load(OUT)}
    state = load(STATE)
    state = state if isinstance(state, dict) else {}
    now = datetime.now(timezone.utc)
    try:
        last_full = datetime.fromisoformat(state["lastFullScan"])
    except (KeyError, ValueError):
        last_full = None
    full = ("--full" in sys.argv or not clips or last_full is None
            or now - last_full > timedelta(days=FULL_DAYS))
    if full:
        print("전체 스캔 모드 (삭제된 클립 정리 포함)")

    seen, added, updated, known = set(), 0, 0, 0
    cursor, i, completed = None, 0, False

    while True:
        data = get(cursor)
        for v in data["data"]:
            c = parse(v)
            seen.add(c["id"])
            old = clips.get(c["id"])
            if old is None:
                clips[c["id"]] = c
                added += 1
                continue
            known += 1
            # 기존 클립은 조회수·제목·썸네일 갱신 (썸네일은 새 값이 있을 때만 덮어씀)
            for k in ("views", "title", "duration", "category", "categoryType"):
                if c[k] is not None and old.get(k) != c[k]:
                    old[k] = c[k]
                    updated += 1
            if c["thumbnail"] and old.get("thumbnail") != c["thumbnail"]:
                old["thumbnail"] = c["thumbnail"]
                updated += 1
        sys.stdout.write(f"\r수집 중 {SPIN[i % 4]} 신규 {added} / 갱신 {updated}")
        sys.stdout.flush()
        i += 1
        cursor = data["page"].get("next")
        if not cursor:
            completed = True
            break
        if not full and known >= REFRESH:
            break
        time.sleep(0.2)

    removed = 0
    if full and completed and seen:
        gone = [k for k in clips if k not in seen]
        # 안전장치: API 이상으로 목록이 비정상적으로 적게 왔을 때 대량 삭제 방지
        if len(gone) <= max(5, len(clips) * 0.3):
            for k in gone:
                del clips[k]
            removed = len(gone)
            state["lastFullScan"] = now.isoformat()
        else:
            print(f"\n경고: 삭제 대상 {len(gone)}개가 너무 많아 정리를 건너뜁니다.")

    out = sorted(clips.values(), key=lambda x: x["date"] or "", reverse=True)
    write_json(OUT, out)
    if out:
        state.update({"lastClipDate": out[0]["date"], "lastClipUID": out[0]["id"]})
    write_json(STATE, state)
    print(f"\n신규 {added}개 / 갱신 {updated}건 / 삭제 {removed}개 / 총 {len(out)}개")


if __name__ == "__main__":
    code = 0
    try:
        main()
    except Exception as e:
        print(f"\n오류: {e}")
        code = 1
    if "--no-pause" not in sys.argv and sys.stdin and sys.stdin.isatty():
        input("엔터를 누르면 종료합니다.")
    sys.exit(code)
