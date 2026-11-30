"""
SafeTrack - Lightweight In-Memory TTL Read Cache
Reduces redundant Cloud Firestore reads across polling and concurrent clients
while automatically invalidating namespaces on any create, update, or delete.
"""

import copy
import os
import threading
import time
from typing import Any, Optional

_LOCK = threading.Lock()
_STORE: dict[str, dict[Any, tuple[float, float, Any]]] = {}

DEFAULT_TTL_SECONDS = float(os.environ.get("SAFETRACK_CACHE_TTL_SECONDS", "12"))


def is_cache_enabled() -> bool:
    return os.environ.get("SAFETRACK_DISABLE_CACHE", "").strip() not in ("1", "true", "TRUE")


def cache_get(namespace: str, key: Any, allow_stale: bool = False) -> Optional[Any]:
    if not is_cache_enabled():
        return None
    now = time.monotonic()
    with _LOCK:
        ns_bucket = _STORE.get(namespace)
        if not ns_bucket or key not in ns_bucket:
            return None
        expires_at, _stored_at, val = ns_bucket[key]
        if now <= expires_at or allow_stale:
            return copy.deepcopy(val)
        return None


def cache_set(namespace: str, key: Any, value: Any, ttl_seconds: float = DEFAULT_TTL_SECONDS) -> None:
    if not is_cache_enabled() or ttl_seconds <= 0:
        return
    now = time.monotonic()
    with _LOCK:
        ns_bucket = _STORE.setdefault(namespace, {})
        # Keep memory bounded if many distinct filter keys are queried
        if len(ns_bucket) > 256:
            ns_bucket.clear()
        ns_bucket[key] = (now + ttl_seconds, now, copy.deepcopy(value))


def invalidate_cache(*namespaces: str) -> None:
    with _LOCK:
        if not namespaces:
            _STORE.clear()
            return
        for ns in namespaces:
            _STORE.pop(ns, None)
