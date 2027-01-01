"""Resolve project terminology consistently across local translation engines."""


def for_market(text, market):
    shared, regional = {}, {}
    for row in text.splitlines():
        scope, separator, pair = row.partition("|")
        source, equal, value = pair.partition("=")
        scope, source, value = scope.strip(), source.strip(), value.strip()
        if not separator or not equal or scope not in {"*", market} or not source or not value:
            continue
        bucket = regional if scope == market else shared
        bucket[source.casefold()] = (source, value)
    # A market-specific choice wins regardless of where the shared rule appeared.
    return dict({**shared, **regional}.values())
