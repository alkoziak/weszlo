import html as html_lib
import json
import os
import re
import sys
from datetime import datetime, timezone
from urllib.parse import parse_qs, unquote, urlparse

import requests as std_requests
from curl_cffi import requests as cffi_requests

SUPABASE_URL = os.environ["SUPABASE_URL"].strip().rstrip("/")
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"].strip()
FB_PAGE_URL = "https://www.facebook.com/Weszlocom"

SB_HEADERS = {
    "apikey": SUPABASE_SERVICE_KEY,
    "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
    "Content-Type": "application/json",
}


def clean_fb_redirect(url: str) -> str:
    if not url:
        return ""
    if "l.facebook.com/l.php" in url:
        parsed = urlparse(url)
        qs = parse_qs(parsed.query)
        if "u" in qs and qs["u"]:
            return unquote(qs["u"][0])
    return url


def find_first_value(obj, target_keys, skip_keys=None):
    if skip_keys is None:
        skip_keys = {"attached_story", "comments", "comment_rendering_instance"}
    queue = [obj]
    visited = 0
    while queue and visited < 1500:
        curr = queue.pop(0)
        visited += 1
        if isinstance(curr, dict):
            for k in target_keys:
                if k in curr and curr[k] is not None:
                    return curr[k]
            for k, v in curr.items():
                if k not in skip_keys and isinstance(v, (dict, list)):
                    queue.append(v)
        elif isinstance(curr, list):
            for item in curr:
                if isinstance(item, (dict, list)):
                    queue.append(item)
    return None


def extract_all_keys(obj, target_key, skip_keys=None):
    if skip_keys is None:
        skip_keys = {"attached_story", "comments"}
    results = []
    stack = [obj]
    while stack:
        curr = stack.pop()
        if isinstance(curr, dict):
            if target_key in curr and curr[target_key] is not None:
                results.append(curr[target_key])
            for k, v in curr.items():
                if k not in skip_keys and isinstance(v, (dict, list)):
                    stack.append(v)
        elif isinstance(curr, list):
            for item in curr:
                if isinstance(item, (dict, list)):
                    stack.append(item)
    return results


def parse_story_node(node: dict) -> dict | None:
    post_id = node.get("post_id") or find_first_value(
        node, ["post_id"], skip_keys={"attached_story", "comments", "feedback"}
    )
    if not post_id:
        return None
    post_id = str(post_id)

    url = find_first_value(node, ["wwwURL", "permalink_url"])
    if not url or not isinstance(url, str) or "facebook.com" not in url:
        url = f"{FB_PAGE_URL}/posts/{post_id}"

    ts = find_first_value(
        node,
        ["creation_time", "publish_time"],
        skip_keys={"attached_story", "comments", "feedback", "attachments", "subattachments"},
    )
    published_at = None
    if isinstance(ts, (int, float)) and ts > 1_000_000_000:
        published_at = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()

    message = None
    comet = node.get("comet_sections", {})
    content_story = comet.get("content", {}).get("story", {}) if isinstance(comet.get("content"), dict) else {}
    msg_obj = content_story.get("message") or node.get("message")
    if isinstance(msg_obj, dict) and isinstance(msg_obj.get("text"), str):
        message = msg_obj["text"].strip()
    else:
        found_msg = find_first_value(node, ["message"], skip_keys={"attached_story", "comments", "feedback"})
        if isinstance(found_msg, dict) and isinstance(found_msg.get("text"), str):
            message = found_msg["text"].strip()

    media_urls = []
    external_url = None
    external_title = None
    post_type = "text"

    attachments_lists = extract_all_keys(node, "attachments", skip_keys={"attached_story", "comments"})
    for att_list in attachments_lists:
        if not isinstance(att_list, list):
            continue
        for att in att_list:
            if not isinstance(att, dict):
                continue
            styles_att = att.get("styles", {}).get("attachment", {}) if isinstance(att.get("styles"), dict) else {}
            if not styles_att:
                styles_att = att

            ext_link = find_first_value(styles_att, ["external_url", "url"])
            target = styles_att.get("target", {}) if isinstance(styles_att.get("target"), dict) else {}
            if target.get("__typename") == "ExternalUrl" or (isinstance(ext_link, str) and "l.facebook.com" in ext_link):
                cleaned = clean_fb_redirect(ext_link or target.get("url", ""))
                if cleaned and "facebook.com" not in cleaned:
                    external_url = cleaned
                    post_type = "link"
                    title_obj = styles_att.get("title_with_entities") or styles_att.get("title")
                    if isinstance(title_obj, dict):
                        external_title = title_obj.get("text")
                    elif isinstance(title_obj, str):
                        external_title = title_obj

            typename = find_first_value(styles_att, ["__typename"])
            if typename == "Video" or "/reel/" in url or "/videos/" in url:
                post_type = "reel" if "/reel/" in url else "video"
            elif typename == "Photo" and post_type == "text":
                post_type = "photo"

            for img_key in ("photo_image", "image", "preferred_thumbnail", "thumbnailImage"):
                for img_obj in extract_all_keys(styles_att, img_key):
                    if isinstance(img_obj, dict) and isinstance(img_obj.get("uri"), str):
                        uri = img_obj["uri"]
                        if uri not in media_urls and "emoji" not in uri and "rsrc.php" not in uri:
                            media_urls.append(uri)

    if not message and not media_urls and not external_url:
        return None

    return {
        "post_id": post_id,
        "url": url,
        "published_at": published_at,
        "post_type": post_type,
        "message": message,
        "external_url": external_url,
        "external_title": external_title,
        "media_urls": media_urls[:5],
    }


def collect_stories_from_json(data, posts_by_id: dict):
    stack = [data]
    while stack:
        curr = stack.pop()
        if isinstance(curr, dict):
            if "comet_sections" in curr and ("post_id" in curr or curr.get("__typename") == "Story"):
                parsed = parse_story_node(curr)
                if parsed:
                    pid = parsed["post_id"]
                    if pid not in posts_by_id:
                        posts_by_id[pid] = parsed
                continue
            for k, v in curr.items():
                if k not in ("attached_story", "comments") and isinstance(v, (dict, list)):
                    stack.append(v)
        elif isinstance(curr, list):
            for item in curr:
                if isinstance(item, (dict, list)):
                    stack.append(item)


def main():
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-User": "?1",
        "Upgrade-Insecure-Requests": "1",
    }

    posts_by_id = {}
    for target_url in ("https://www.facebook.com/Weszlocom/", "https://web.facebook.com/Weszlocom/"):
        r = cffi_requests.get(target_url, headers=headers, impersonate="chrome", allow_redirects=False, timeout=20)
        print(f"[FETCH] {target_url} -> HTTP {r.status_code} (len={len(r.text)})")
        if r.status_code != 200:
            continue
        scripts = re.findall(r'<script[^>]*type="application/json"[^>]*>(.*?)</script>', r.text, re.S)
        for s in scripts:
            try:
                collect_stories_from_json(json.loads(html_lib.unescape(s)), posts_by_id)
            except Exception:
                continue
        if posts_by_id:
            break

    if not posts_by_id:
        print("[WARN] Brak postów (Facebook przekierował ten runner na logowanie).")
        return

    ids_param = ",".join(posts_by_id.keys())
    chk = std_requests.get(f"{SUPABASE_URL}/rest/v1/posts?post_id=in.({ids_param})&select=post_id", headers=SB_HEADERS, timeout=20)
    existing = {str(x["post_id"]) for x in chk.json()} if chk.status_code == 200 else set()

    new_rows = []
    now_iso = datetime.now(timezone.utc).isoformat()
    for pid, row in posts_by_id.items():
        if pid not in existing:
            row["updated_at"] = now_iso
            new_rows.append(row)

    if not new_rows:
        print(f"[INFO] Najnowszy post ({list(posts_by_id.keys())[0]}) jest już w Supabase.")
        return

    ins = std_requests.post(
        f"{SUPABASE_URL}/rest/v1/posts?on_conflict=post_id",
        headers={**SB_HEADERS, "Prefer": "resolution=ignore-duplicates"},
        json=new_rows,
        timeout=20,
    )
    if ins.status_code not in (200, 201):
        print(f"[ERROR] Supabase {ins.status_code}: {ins.text}")
        sys.exit(1)

    print(f"[OK] Dodano {len(new_rows)} nowy post do Supabase!")


if __name__ == "__main__":
    main()
