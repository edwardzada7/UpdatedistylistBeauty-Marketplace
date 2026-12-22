"""Retry database READS that fail for a split second.

Under load the shared database client sometimes raises "[Errno 11] Resource temporarily unavailable" (or a dropped
connection) and the app shows "Something went wrong on our end". Reading again a moment later works, so GET requests
are retried a couple of times. Writes are never retried (that could save something twice).
Safe by design: if the library layout differs, nothing is patched and the app behaves as before.
"""
import errno
import logging
import time

logger = logging.getLogger("db_retry")
_TRANSIENT_NAMES = {"ReadError", "ConnectError", "RemoteProtocolError", "PoolTimeout", "ReadTimeout", "WriteError", "LocalProtocolError"}


def _is_transient(exc: BaseException) -> bool:
    seen = 0
    while exc is not None and seen < 5:
        if isinstance(exc, OSError) and getattr(exc, "errno", None) in (errno.EAGAIN, errno.ECONNRESET, errno.EPIPE):
            return True
        if type(exc).__name__ in _TRANSIENT_NAMES or "temporarily unavailable" in str(exc).lower():
            return True
        exc = exc.__cause__ or exc.__context__
        seen += 1
    return False


def install() -> None:
    try:
        import postgrest._sync.request_builder as rb
    except Exception as exc:  # noqa: BLE001
        logger.warning("db_retry not installed: %s", exc)
        return
    patched = 0
    for name in dir(rb):
        cls = getattr(rb, name)
        if not (isinstance(cls, type) and name.startswith("Sync") and "execute" in cls.__dict__):
            continue
        orig = cls.execute
        if getattr(orig, "_retrying", False):
            continue

        def make(orig_fn):
            def execute(self, *a, **kw):
                if str(getattr(self, "http_method", "") or "").upper() != "GET":
                    return orig_fn(self, *a, **kw)
                for attempt in range(3):
                    try:
                        return orig_fn(self, *a, **kw)
                    except Exception as exc:  # noqa: BLE001
                        if attempt == 2 or not _is_transient(exc):
                            raise
                        time.sleep(0.15 * (attempt + 1))
            execute._retrying = True  # type: ignore[attr-defined]
            return execute

        cls.execute = make(orig)
        patched += 1
    logger.info("db_retry installed on %d request builders", patched)
