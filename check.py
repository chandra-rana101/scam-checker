"""Try it in the terminal: python3 check.py "your message" """

import sys

from app.checker.language import in_language
from app.checker.score import check

if len(sys.argv) != 2:
    sys.exit('Usage: python3 check.py "your message"')

result = check(sys.argv[1])
print(f"{result['risk']} ({result['score']} points)")
for reason in in_language(result, "en")["reasons"]:
    print(f" - {reason}")
