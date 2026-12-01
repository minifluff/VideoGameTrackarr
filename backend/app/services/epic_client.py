import asyncio
import json
import logging
import time
from dataclasses import dataclass, field
from urllib.parse import parse_qs, quote, urlparse

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.services.exceptions import ConflictError

logger = logging.getLogger(__name__)

# Epic has no public API for a player's own library, so this signs in the way the open-source
# Epic launchers do (Legendary, Heroic): with the Epic Games launcher's own OAuth client, whose
# id and secret are public. Epic only sends that client's sign-in back to its own page, which
# shows a small JSON document with an authorizationCode; the user pastes it into the
# Integrations page (see epic_service.connect). Their own secret is the refresh token this
# returns, kept on the user row. First written by @MaomaoADHD for the Epic connector in PR #59.
EPIC_CLIENT_ID = "34a02cf8f4414e29b15921876da36f9a"
EPIC_CLIENT_SECRET = "daafbccc737745039dffe53d94fc76cf"
EPIC_OAUTH_URL = "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token"
EPIC_LIBRARY_URL = "https://library-service.live.use1a.on.epicgames.com/library/api/public/items"
EPIC_CATALOG_URL = (
    "https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/{namespace}/bulk/items"
)
# Single catalog item, for the temporary 112 Operator diagnostic probe: the bulk
# lookup omits whole games, and this endpoint may still know them by id.
EPIC_CATALOG_ITEM_URL = (
    "https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace/{namespace}/items/{item_id}"
)
# Epic's services expect the launcher's user agent from the launcher's client.
EPIC_USER_AGENT = "UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit"
EPIC_LOGIN_URL = "https://www.epicgames.com/id/login?redirectUrl=" + quote(
    f"https://www.epicgames.com/id/api/redirect?clientId={EPIC_CLIENT_ID}&responseType=code", safe=""
)

# The Unreal Engine marketplace's namespace: assets, not games.
_UNREAL_NAMESPACE = "ue"
# How many catalog items go into one bulk lookup. Left at 50: the request shape
# is unchanged, so there is no new risk of the catalog service rejecting a
# longer id list — the speedup comes from fetching batches concurrently, not
# from bigger ones.
_CATALOG_BATCH_SIZE = 50
# A short pause between catalog lookups starting (one per namespace batch), to
# stay polite. Lookups run concurrently (see _CATALOG_CONCURRENCY), so this
# spaces request starts rather than serialising whole round trips.
_CATALOG_PACE_SECONDS = 0.2
# At most this many catalog bulk lookups in flight at once.
_CATALOG_CONCURRENCY = 4
# At most this many single-item diagnostic probes in flight at once.
_PROBE_CONCURRENCY = 8
# The box art kinds the catalog offers, best first.
_COVER_IMAGE_TYPES = ("DieselGameBoxTall", "OfferImageTall", "DieselStoreFrontTall", "Thumbnail")

# Same reasoning as gog_client.py: transient network/5xx failures are worth retrying, a 4xx
# (bad code, revoked token) never gets better on retry.
_retryable = retry(
    retry=retry_if_exception_type((httpx.TransportError, httpx.HTTPStatusError)),
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=0.5, max=4),
    reraise=True,
)


class EpicAuthError(Exception):
    """Epic rejected the sign-in: a bad or spent code, or an expired or revoked refresh token.
    The user signs in to Epic again on the Integrations page."""


class EpicNotConnectedError(ConflictError):
    """No Epic account is connected yet. A 409, so the frontend shows its "connect Epic
    first" state instead of a generic error."""


@dataclass
class EpicTokens:
    access_token: str
    refresh_token: str
    account_id: str
    display_name: str | None
    expires_in: int


@dataclass
class EpicOwnedGame:
    catalog_item_id: str
    namespace: str
    # The store's product id, when the library record has one: IGDB keys some Epic games by it.
    product_id: str | None
    name: str
    cover_url: str | None
    # The platforms this title is owned on: the library record's own platform
    # list first ("Windows", "Mac", "Android", "iOS", ...), falling back to the
    # catalog item's releaseInfo platformTag values when the record carries no
    # usable list. Empty when neither said — the service layer falls back to the
    # picked/default platform then.
    platform_tags: list[str] = field(default_factory=list)

    def lookup_ids(self) -> list[str]:
        """Every id IGDB may file this game under as an Epic Games Store external game."""
        return list(dict.fromkeys(uid for uid in (self.catalog_item_id, self.namespace, self.product_id) if uid))


def extract_code(pasted: str) -> str:
    """The authorization code from what the user pasted: the JSON page Epic shows after signing
    in, an address carrying ?code=, or the bare code."""
    candidate = (pasted or "").strip()
    if not candidate:
        raise EpicAuthError("Paste what Epic showed after you signed in")
    if candidate.startswith("{"):
        try:
            payload = json.loads(candidate)
        except ValueError as exc:
            raise EpicAuthError("That isn't the whole page Epic showed — copy all of it and paste it again") from exc
        code = payload.get("authorizationCode") if isinstance(payload, dict) else None
        if not code:
            raise EpicAuthError("Epic's page has no sign-in code — sign in to Epic again and paste the new page")
        return str(code)
    if "://" in candidate:
        codes = parse_qs(urlparse(candidate).query).get("code", [])
        if not codes:
            raise EpicAuthError("That address has no sign-in code — sign in to Epic again and paste the new page")
        return codes[0]
    return candidate


class EpicClient:
    def __init__(
        self,
        refresh_token: str | None = None,
        http_client: httpx.AsyncClient | None = None,
        access_token: str | None = None,
        access_token_expires_at: float | None = None,
    ) -> None:
        self._refresh_token = refresh_token
        self._http = http_client or httpx.AsyncClient(timeout=30.0, headers={"User-Agent": EPIC_USER_AGENT})
        self._access_token_value = access_token
        self._access_token_expires_at = access_token_expires_at or 0.0

    @property
    def refresh_token(self) -> str | None:
        """The current refresh token. Epic returns a new one on every refresh, so callers save
        this back to the user row after any authenticated call."""
        return self._refresh_token

    async def aclose(self) -> None:
        await self._http.aclose()

    async def __aenter__(self) -> "EpicClient":
        return self

    async def __aexit__(self, *exc_info: object) -> None:
        await self.aclose()

    @staticmethod
    async def exchange_code(code: str, http_client: httpx.AsyncClient | None = None) -> EpicTokens:
        """Swaps the sign-in code for tokens. Not retried: a code is single-use."""
        client = http_client or httpx.AsyncClient(timeout=30.0, headers={"User-Agent": EPIC_USER_AGENT})
        try:
            return await _token_request(
                client,
                {"grant_type": "authorization_code", "code": code, "token_type": "eg1"},
                "That Epic sign-in didn't work — sign in again and paste the new page",
            )
        finally:
            if http_client is None:
                await client.aclose()

    async def _access_token(self) -> str:
        now = time.time()
        if self._access_token_value is not None and now < self._access_token_expires_at - 60:
            return self._access_token_value
        if not self._refresh_token:
            raise EpicNotConnectedError("Epic isn't connected yet — connect it in Settings → Integrations")
        tokens = await _token_request(
            self._http,
            {"grant_type": "refresh_token", "refresh_token": self._refresh_token, "token_type": "eg1"},
            "Epic's sign-in has expired — sign in to Epic again on the Integrations page",
        )
        self._refresh_token = tokens.refresh_token
        self._access_token_value = tokens.access_token
        self._access_token_expires_at = now + tokens.expires_in
        return tokens.access_token

    async def _get_once(self, url: str, params: dict[str, str]) -> dict:
        """One authenticated GET, no retries. _get is the retried form of this;
        the diagnostic probe calls this directly, because a 404 from it is an
        answer, not a transient failure worth retrying."""
        access_token = await self._access_token()
        try:
            response = await self._http.get(url, params=params, headers={"Authorization": f"bearer {access_token}"})
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code in (400, 401, 403):
                raise EpicAuthError(
                    "Epic rejected the saved sign-in — sign in to Epic again on the Integrations page"
                ) from exc
            raise
        return response.json()

    @_retryable
    async def _get(self, url: str, params: dict[str, str]) -> dict:
        return await self._get_once(url, params)

    async def _fetch_catalog_batch(self, namespace: str, batch: list[str], semaphore: asyncio.Semaphore) -> dict:
        """One bulk catalog lookup, capped by the semaphore so only a few run at once."""
        async with semaphore:
            return await self._get(
                EPIC_CATALOG_URL.format(namespace=namespace),
                {
                    "id": ",".join(batch),
                    "includeMainGameDetails": "true",
                    "country": "US",
                    "locale": "en",
                },
            )

    async def _probe_single_item(self, missing: dict, semaphore: asyncio.Semaphore) -> tuple[str, dict | Exception]:
        """One attempt at the single-item endpoint for a catalog-missing id.
        TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
        Deliberately _get_once, not the retried _get: a 404 means the endpoint
        doesn't know the id, and retrying it (3 attempts with backoff, per
        missing id) would add minutes to the import. Any failure is returned,
        not raised — the caller logs it and the import goes on."""
        item_id = str(missing.get("catalogItemId"))
        namespace = str(missing.get("namespace"))
        async with semaphore:
            try:
                return item_id, await self._get_once(
                    EPIC_CATALOG_ITEM_URL.format(namespace=namespace, item_id=item_id),
                    {"country": "US", "locale": "en"},
                )
            except (httpx.HTTPStatusError, EpicAuthError, httpx.TransportError) as exc:
                return item_id, exc

    async def get_owned_games(self) -> list[EpicOwnedGame]:
        """Every game in the account: the library's records, then the catalog for their names,
        box art and kind. DLC and other add-ons (items with a main game), Unreal Engine assets
        and anything not in the catalog's games category are left out.

        The catalog bulk lookup silently omits whole games at once (base game and all its
        DLCs together — Fallout: New Vegas, Civilization VI, 112 Operator and others):
        those records are surfaced from their own library data instead, titled by their
        sandboxName and grouped so one game's records collapse to one row per platform
        set (see _games_from_missing_records)."""
        records: list[dict] = []
        cursor: str | None = None
        # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
        library_pages = 0
        library_total_count: int | str = "absent"
        library_metadata_keys: set[str] = set()
        while True:
            params = {"includeMetadata": "true", **({"cursor": cursor} if cursor else {})}
            page = await self._get(EPIC_LIBRARY_URL, params)
            page_records = page.get("records") or []
            records += page_records
            metadata = page.get("responseMetadata") or {}
            if isinstance(metadata, dict):
                library_metadata_keys.update(metadata)
                if library_total_count == "absent" and "totalCount" in metadata:
                    library_total_count = metadata.get("totalCount")
            cursor = metadata.get("nextCursor") if isinstance(metadata, dict) else None
            library_pages += 1
            # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
            logger.info(
                "EPIC-DIAG library page %s: %s records, nextCursor=%s",
                library_pages,
                len(page_records),
                "present" if cursor else "absent",
            )
            if not cursor:
                break
        # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
        logger.info(
            "EPIC-DIAG library fetch complete: %s records in %s pages, totalCount=%s, responseMetadataKeys=%s",
            len(records),
            library_pages,
            library_total_count,
            sorted(library_metadata_keys),
        )

        by_namespace: dict[str, dict[str, dict]] = {}
        for record in records:
            namespace, item_id = record.get("namespace"), record.get("catalogItemId")
            if not namespace or not item_id or namespace == _UNREAL_NAMESPACE:
                continue
            by_namespace.setdefault(namespace, {})[str(item_id)] = record

        games: list[EpicOwnedGame] = []
        missing_records: list[dict] = []
        # The bulk lookups run concurrently — batch starts still spaced
        # _CATALOG_PACE_SECONDS apart, at most _CATALOG_CONCURRENCY in flight
        # — then are processed in namespace/batch order, so the rows are
        # identical to the old sequential fetch. Only the wall time changes:
        # ~19 sequential round trips become ~4s of overlapping ones.
        catalog_semaphore = asyncio.Semaphore(_CATALOG_CONCURRENCY)
        fetches: list[tuple[str, dict[str, dict], list[str], asyncio.Task[dict]]] = []
        first_fetch = True
        for namespace, items in by_namespace.items():
            item_ids = list(items)
            for start in range(0, len(item_ids), _CATALOG_BATCH_SIZE):
                if not first_fetch:
                    await asyncio.sleep(_CATALOG_PACE_SECONDS)
                first_fetch = False
                batch = item_ids[start : start + _CATALOG_BATCH_SIZE]
                fetches.append(
                    (
                        namespace,
                        items,
                        batch,
                        asyncio.create_task(self._fetch_catalog_batch(namespace, batch, catalog_semaphore)),
                    )
                )
        catalogs = await asyncio.gather(*(task for _, _, _, task in fetches), return_exceptions=True)
        for (namespace, items, batch, _), catalog in zip(fetches, catalogs, strict=True):
            if isinstance(catalog, BaseException):
                raise catalog
            for item_id in batch:
                if item_id not in catalog:
                    missing_records.append(items[item_id])
            for item_id, item in catalog.items():
                if _is_base_game(item):
                    record = items[item_id]
                    # The record says what this account owns; the catalog's
                    # releaseInfo only says where the title is released. A game
                    # owned only on Android can share the PC listing in the bulk
                    # lookup, so its releaseInfo says Windows while the record
                    # says Android — the record wins, or the game lands on PC.
                    # Fall back to the catalog tags when the record carries no
                    # usable platform list.
                    record_tags = _record_platform_tags(record)
                    games.append(
                        EpicOwnedGame(
                            catalog_item_id=item_id,
                            namespace=namespace,
                            product_id=_str_or_none(record.get("productId")),
                            name=str(item.get("title") or item_id),
                            cover_url=_cover_url(item),
                            platform_tags=record_tags or _platform_tags(item),
                        )
                    )
        # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
        # The single-item catalog endpoint may return titles the bulk lookup omits
        # (which would also identify the title-less "Live" records): probe each
        # catalog-missing id once and log what comes back. A miss never fails the
        # import; the surfaced rows below are unchanged by this probe. The probes
        # run concurrently and log in missing-record order; each is a single
        # attempt (see _probe_single_item), so ~210 missing ids cost seconds,
        # not the minutes the retried probe used to add.
        probe_semaphore = asyncio.Semaphore(_PROBE_CONCURRENCY)
        probe_results = await asyncio.gather(
            *(self._probe_single_item(missing, probe_semaphore) for missing in missing_records)
        )
        for item_id, result in probe_results:
            if isinstance(result, httpx.HTTPStatusError):
                status = result.response.status_code
                if status == 404:
                    # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
                    logger.info("EPIC-DIAG single-item %s not found (HTTP 404)", item_id)
                else:
                    # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
                    logger.info("EPIC-DIAG single-item %s error HTTP %s", item_id, status)
            elif isinstance(result, Exception):
                # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
                logger.info("EPIC-DIAG single-item %s error: %s", item_id, result)
            else:
                # TEMPORARY DIAGNOSTIC (112 Operator library fetch) — remove once diagnosed.
                logger.info(
                    "EPIC-DIAG single-item %s found title=%s",
                    item_id,
                    result.get("title") if isinstance(result, dict) else None,
                )
        games.extend(_games_from_missing_records(missing_records))
        return games


# The sandbox name Epic files untitled library records under: it carries no game
# title, so records under it can never become a row.
_MISSING_SANDBOX_SKIP_NAMES = frozenset({"Live"})
# The library record's platform values are not the catalog's platformTag values:
# "Win32" is the same Windows release.
_RECORD_PLATFORM_ALIASES = {"win32": "Windows"}


def _record_platform_tags(record: dict) -> list[str]:
    """The library record's own platform list, normalized the way the catalog's
    releaseInfo tags are: aliases resolved, blanks and non-strings dropped,
    duplicates removed, sorted so the same platforms always group together."""
    platforms = record.get("platform")
    if isinstance(platforms, str):
        platforms = [platforms]
    if not isinstance(platforms, list):
        return []
    tags: list[str] = []
    for platform in platforms:
        if not isinstance(platform, str) or not platform.strip():
            continue
        tag = _RECORD_PLATFORM_ALIASES.get(platform.strip().lower(), platform.strip())
        if tag not in tags:
            tags.append(tag)
    return sorted(tags)


def _games_from_missing_records(records: list[dict]) -> list[EpicOwnedGame]:
    """Games for the library records the catalog bulk lookup returned nothing for.

    Each record is titled by its sandboxName (the game's title — the catalog never
    supplies one for these) and tagged from its own platform list, with no cover.
    Records for one game collapse to a single row per platform set, so a base game
    and its DLCs become one row: within a group the record with the shortest
    appName wins, ties broken by the lexicographically smallest appName, which
    picks the base game's record (e.g. "Kinglet" over "KingletGatheringStorm").
    Records with no usable title are skipped. The games flow through the normal
    import path unchanged — IGDB title matching and platform resolution read
    name/platform_tags exactly as they do for catalog games."""
    groups: dict[tuple[str, tuple[str, ...]], dict] = {}
    for record in records:
        name = record.get("sandboxName")
        if not isinstance(name, str) or not name.strip() or name.strip() in _MISSING_SANDBOX_SKIP_NAMES:
            continue
        name = name.strip()
        key = (name, tuple(_record_platform_tags(record)))
        app_name = str(record.get("appName") or "")
        current = groups.get(key)
        if current is None:
            groups[key] = record
            continue
        current_app_name = str(current.get("appName") or "")
        if (len(app_name), app_name) < (len(current_app_name), current_app_name):
            groups[key] = record
    return [
        EpicOwnedGame(
            catalog_item_id=str(record["catalogItemId"]),
            namespace=str(record["namespace"]),
            product_id=_str_or_none(record.get("productId")),
            name=name,
            cover_url=None,
            platform_tags=list(tags),
        )
        for (name, tags), record in groups.items()
    ]


async def _token_request(client: httpx.AsyncClient, data: dict[str, str], rejected: str) -> EpicTokens:
    response = await client.post(EPIC_OAUTH_URL, data=data, auth=(EPIC_CLIENT_ID, EPIC_CLIENT_SECRET))
    if response.status_code in (400, 401, 403):
        raise EpicAuthError(rejected)
    response.raise_for_status()
    payload = response.json()
    access_token, refresh_token = payload.get("access_token"), payload.get("refresh_token")
    account_id = payload.get("account_id")
    if not access_token or not refresh_token or not account_id:
        raise EpicAuthError("Epic's sign-in response was missing the login details — sign in again")
    return EpicTokens(
        access_token=str(access_token),
        refresh_token=str(refresh_token),
        account_id=str(account_id),
        display_name=_str_or_none(payload.get("displayName")),
        expires_in=int(payload.get("expires_in") or 3600),
    )


def _is_base_game(item: dict) -> bool:
    categories = {category.get("path") for category in item.get("categories") or [] if isinstance(category, dict)}
    return "games" in categories and not item.get("mainGameItem")


def _cover_url(item: dict) -> str | None:
    images = {image.get("type"): image.get("url") for image in item.get("keyImages") or [] if isinstance(image, dict)}
    return next((str(images[kind]) for kind in _COVER_IMAGE_TYPES if images.get(kind)), None)


def _platform_tags(item: dict) -> list[str]:
    """The platformTag values from the catalog item's releaseInfo list: which platforms
    this title is released on. The public catalog fetch needs a sign-in, so the shape
    can't be probed from the sandbox — every level is guarded, and a malformed item
    yields no tags (the service layer falls back to the picked/default platform)
    instead of breaking the import."""
    release_info = item.get("releaseInfo")
    if not isinstance(release_info, list):
        return []
    tags: list[str] = []
    for release in release_info:
        if not isinstance(release, dict):
            continue
        tag = release.get("platformTag")
        if isinstance(tag, str) and tag.strip():
            tags.append(tag.strip())
    return tags


def _str_or_none(value: object) -> str | None:
    return str(value) if value else None
