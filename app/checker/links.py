"""Checks links by reading them. It never opens a link."""

import ipaddress
import re
import tomllib
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit

from app.checker.text import INVISIBLE, LOOKALIKES

BRANDS = tomllib.loads(
    (Path(__file__).parents[2] / "data" / "brands.toml").read_text("utf-8")
)["brand"]

SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at"}

# Links without http:// are only accepted with a known ending. Otherwise a
# missing space, as in "eSewa.Please call", would look like a website.
ENDINGS = (
    "com net org info biz xyz top shop online site club live app dev io co me cc link click vip icu "
    "store tech support help win np ae in uk us pk bd lk ru cn tk ml ga cf gq ly gl gle to"
).split()
ENDING = "|".join(ENDINGS + [e.upper() for e in ENDINGS])
URL = re.compile(
    rf"(?:[hH][tT][tT][pP][sS]?://|[wW][wW][wW]\.)[^\s<>\"']+"
    rf"|(?<![\w@.-])(?:[\w-]+\.)+(?:{ENDING})\b(?![\w@-])(?:[/?:][^\s<>\"']*)?"
)


def split_url(url):
    """Returns (host, has_at_sign). The host is None if the link is broken."""
    url = url.rstrip(".,;:!?)]}").replace("\\", "/")
    if "://" not in url:
        url = "http://" + url
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").strip(".")
        labels = [
            label[4:].encode("ascii").decode("punycode") if label.startswith("xn--") else label
            for label in host.split(".")
        ]
    except (ValueError, UnicodeError):
        return None, False
    return ".".join(labels) or None, "@" in parts.netloc


def find_hosts(message):
    message = INVISIBLE.sub("", message)
    return [split_url(match.group()) for match in URL.finditer(message)]


def plain_letters(host):
    """Turns look-alike letters into the English letters they imitate."""
    host = unicodedata.normalize("NFKD", host.lower())
    host = "".join(c for c in host if not unicodedata.combining(c))
    return host.translate(LOOKALIKES)


def one_letter_different(a, b):
    if a == b or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        wrong = [i for i in range(len(a)) if a[i] != b[i]]
        swapped = len(wrong) == 2 and wrong[1] == wrong[0] + 1 and (
            a[wrong[0]] == b[wrong[1]] and a[wrong[1]] == b[wrong[0]]
        )
        return len(wrong) == 1 or swapped
    short, long = sorted((a, b), key=len)
    return any(long[:i] + long[i + 1:] == short for i in range(len(long)))


def is_official(host, brand):
    return any(host == d or host.endswith("." + d) for d in brand["domains"])


def copied_brand(host):
    if any(is_official(host, brand) for brand in BRANDS):
        return None
    labels = plain_letters(host).split(".")[:-1]
    # Scammers also write 0 for o, 3 for e, and 1 for l or i
    versions = labels + [
        label.translate(str.maketrans("035", "oes")).replace("1", one)
        for label in labels
        for one in "li"
    ]
    for brand in BRANDS:
        for word in brand["words"]:
            for label in versions:
                if word in label.split("-"):
                    return brand["name"]
                if brand["inside"] and word in label.replace("-", ""):
                    return brand["name"]
                if len(word) >= 5 and brand["inside"] and any(
                    one_letter_different(part, word) for part in label.split("-")
                ):
                    return brand["name"]
    return None


ACTION = re.compile(r"\b(?:verify|log ?in|sign in|update|confirm|claim|pay|unlock|activate|refund)\b", re.I)


def is_known(host):
    return any(is_official(host, brand) for brand in BRANDS)


def official_hosts(message):
    """The links in a message that are real websites of brands we know."""
    return sorted({host for host, has_at in find_hosts(message) if host and not has_at and is_known(host)})


def is_ip(host):
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def check_links(message):
    """Returns ({name: points}, copied brand or None)."""
    found, copied = {}, None
    for host, has_at in find_hosts(message):
        if host is None:
            found["broken_link"] = 30
            continue
        brand = copied_brand(host)
        if brand:
            copied = brand
            found["copied_brand"] = 60
        if has_at:
            found["hidden_address"] = 40
        if is_ip(host):
            found["ip_address"] = 40
        if plain_letters(host) != host.lower() and re.search("[a-z]", host.lower()):
            found["fake_letters"] = 40
        if host.lower().removeprefix("www.") in SHORTENERS:
            found["short_link"] = 30
        if not is_known(host) and ACTION.search(URL.sub(" ", message)):
            found["unknown_link"] = 30
    return found, copied
