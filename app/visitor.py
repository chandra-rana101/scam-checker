"""Recognises a visitor for the daily limit, without keeping their address."""

import hashlib
import hmac
import ipaddress
import os
import secrets

# New on every start and never saved, so the scrambled address cannot be traced later
KEY = secrets.token_bytes(32)


def visitor_id(request):
    """TRUSTED_PROXIES is how many servers stand between the visitor and the app.

    Each one adds an address to the END of X-Forwarded-For. A visitor can write
    fake addresses at the start, so we count from the end.
    """
    address = request.remote_addr or ""
    proxies = int(os.environ.get("TRUSTED_PROXIES") or 0)
    if proxies:
        chain = [part.strip() for part in request.headers.get("X-Forwarded-For", "").split(",")]
        if len(chain) >= proxies:
            address = chain[-proxies]
    try:
        ip = ipaddress.ip_address(address)
        if ip.version == 6:  # one home usually gets a whole /64 block
            address = str(ipaddress.ip_network(f"{ip}/64", strict=False))
    except ValueError:
        address = "unknown"
    return hmac.new(KEY, address.encode(), hashlib.sha256).hexdigest()
