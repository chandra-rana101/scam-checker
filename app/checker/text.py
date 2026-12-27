"""Cleans up tricks scammers use to hide words, such as look-alike letters."""

import re
import unicodedata

# Russian and Greek letters that look the same as English ones
LOOKALIKES = str.maketrans("аеорсухіјѕԁһοαν", "aeopcyxijsdhoav")
INVISIBLE = re.compile("[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]")

COMMON_ENGLISH = set(
    "a an the is are was were be to of in on for and or not no this that it i me my you your we our "
    "they he she his her with from at by as if have has had do does did can will please hi hello dear "
    "send pay click call called asked account bank now today free win won job message money get".split()
)


def normalize(message):
    text = INVISIBLE.sub("", unicodedata.normalize("NFKC", message))
    return text.lower().replace("\u2019", "'").translate(LOOKALIKES)


def understands(text):
    """False when the message does not look like English, the only language we have rules for."""
    words = re.findall(r"[^\W\d_]+", text)
    return len(words) < 2 or any(word in COMMON_ENGLISH for word in words)
