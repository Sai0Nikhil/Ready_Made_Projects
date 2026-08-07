import threading
import time
import uuid
import json
import logging
import os
from urllib.parse import urlsplit, urlunsplit

from app.core.config import get_settings

try:
    from pymongo import MongoClient
    from pymongo.errors import ServerSelectionTimeoutError, ConnectionFailure
except Exception:  # pragma: no cover - optional dependency in some environments
    MongoClient = None

    class ServerSelectionTimeoutError(Exception):
        pass

    class ConnectionFailure(Exception):
        pass

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("Database")

# Connection settings flow from the central Settings object (single source of
# truth); JSON_DB_FILE stays env-driven because it is a dev/test-only concern.
_settings = get_settings()
MONGO_URI = _settings.mongo_uri
DB_NAME = _settings.mongo_db_name
JSON_DB_FILE = os.getenv("JSON_DB_FILE", os.path.join(os.path.dirname(__file__), "mock_db.json"))

# Serializes read-modify-write cycles of the mock JSON store (dev/test only).
_JSON_DB_LOCK = threading.RLock()
MONGO_MAX_POOL_SIZE = _settings.mongo_max_pool_size
MONGO_MIN_POOL_SIZE = _settings.mongo_min_pool_size
MONGO_SERVER_SELECTION_TIMEOUT_MS = _settings.mongo_server_selection_timeout_ms


def _mask_mongo_uri(uri):
    try:
        parsed = urlsplit(uri)
        if "@" not in parsed.netloc:
            return uri
        credentials, host = parsed.netloc.rsplit("@", 1)
        username = credentials.split(":", 1)[0]
        return urlunsplit((parsed.scheme, f"{username}:***@{host}", parsed.path, parsed.query, parsed.fragment))
    except Exception:
        return "<invalid-mongo-uri>"


def _is_production_env():
    # Fail-closed guard: production deployments must never silently fall back
    # to the mock JSON store (it would mean silent data loss in a container).
    return _settings.is_production

# Process-local parsed copy of the mock store. Reads are served from memory;
# mutations update memory and write through to disk atomically. External edits
# to the file while the process runs are NOT picked up (restart required) —
# acceptable for a dev/test store, and the only way to avoid O(file-size)
# parse+serialize on every operation.
_JSON_DB_CACHE: dict[str, dict] = {}


def _load_db_data(db_file):
    with _JSON_DB_LOCK:
        cached = _JSON_DB_CACHE.get(db_file)
        if cached is not None:
            return cached
        data = {}
        if os.path.exists(db_file):
            try:
                with open(db_file, "r") as f:
                    data = json.load(f)
            except Exception:
                data = {}
        if not isinstance(data, dict):
            data = {}
        _JSON_DB_CACHE[db_file] = data
        return data


def _write_json_atomic(path, data):
    """Write JSON via a temp file + rename so a crash mid-write cannot
    leave a truncated, unparseable mock store behind.

    Retries the rename: on Windows, os.replace transiently fails with
    PermissionError when another handle (indexer, AV) holds the file.
    """
    tmp_path = f"{path}.{threading.get_ident()}.tmp"
    with open(tmp_path, "w") as f:
        json.dump(data, f, indent=4)
    for attempt in range(5):
        try:
            os.replace(tmp_path, path)
            return
        except PermissionError:
            if attempt < 4:
                time.sleep(0.01)
    # Fall back to a direct write rather than losing the mutation.
    try:
        with open(path, "w") as f:
            json.dump(data, f, indent=4)
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


class JSONCollection:
    def __init__(self, db_file, name):
        self.db_file = db_file
        self.name = name
        self._ensure_db()

    def _ensure_db(self):
        with _JSON_DB_LOCK:
            data = _load_db_data(self.db_file)
            if self.name not in data:
                data[self.name] = []
                _write_json_atomic(self.db_file, data)

    def _read(self):
        with _JSON_DB_LOCK:
            data = _load_db_data(self.db_file)
            # Deep copy: callers must never mutate the cached store by accident.
            return json.loads(json.dumps(data.get(self.name, []), default=str))

    def _write(self, items):
        with _JSON_DB_LOCK:
            data = _load_db_data(self.db_file)
            data[self.name] = items
            _write_json_atomic(self.db_file, data)

    def _matches(self, item, filter_dict):
        if not filter_dict:
            return True
        for k, v in filter_dict.items():
            if k == "_id":
                if str(item.get("_id")) != str(v):
                    return False
            elif k == "$or":
                if not isinstance(v, list):
                    return False
                if not any(self._matches(item, sub_filter) for sub_filter in v):
                    return False
            elif isinstance(v, dict) and ("$lt" in v or "$gte" in v):
                if "$lt" in v:
                    # ISO-8601 strings compare lexicographically; used by expiry purges.
                    if not str(item.get(k, "")) < str(v["$lt"]):
                        return False
                if "$gte" in v:
                    # Numeric comparison; used by threshold checks (e.g. lockout counters).
                    try:
                        if float(item.get(k) or 0) < float(v["$gte"]):
                            return False
                    except (TypeError, ValueError):
                        return False
            elif item.get(k) != v:
                return False
        return True

    def find(self, filter_dict=None):
        if filter_dict is None:
            filter_dict = {}
        items = self._read()
        return [item for item in items if self._matches(item, filter_dict)]

    def find_one(self, filter_dict=None):
        if filter_dict is None:
            filter_dict = {}
        items = self._read()
        for item in items:
            if self._matches(item, filter_dict):
                return item
        return None

    def insert_one(self, document):
        with _JSON_DB_LOCK:
            items = self._read()
            if "_id" not in document:
                document["_id"] = str(uuid.uuid4())
            # Convert any non-serializable elements or copy
            doc_copy = json.loads(json.dumps(document, default=str))
            items.append(doc_copy)
            self._write(items)
        
        class InsertResult:
            def __init__(self, inserted_id):
                self.inserted_id = inserted_id
        return InsertResult(doc_copy["_id"])

    def _apply_update(self, item, update_dict):
        if "$set" in update_dict:
            for k, v in update_dict["$set"].items():
                item[k] = v
        if "$inc" in update_dict:
            for k, v in update_dict["$inc"].items():
                item[k] = int(item.get(k) or 0) + int(v)

    def update_one(self, filter_dict, update_dict):
        with _JSON_DB_LOCK:
            items = self._read()
            matched = False
            for item in items:
                if self._matches(item, filter_dict):
                    self._apply_update(item, update_dict)
                    matched = True
                    break
            if matched:
                self._write(items)

        class UpdateResult:
            def __init__(self, matched_count):
                self.matched_count = 1 if matched_count else 0
        return UpdateResult(matched)

    def update_many(self, filter_dict, update_dict):
        # Match MongoDB semantics: update every matching document, not just the first.
        with _JSON_DB_LOCK:
            items = self._read()
            matched = 0
            for item in items:
                if self._matches(item, filter_dict):
                    self._apply_update(item, update_dict)
                    matched += 1
            if matched:
                self._write(items)

        class UpdateResult:
            def __init__(self, matched_count):
                self.matched_count = matched_count
        return UpdateResult(matched)

    def find_one_and_update(self, filter_dict, update_dict):
        """Atomically update the first matching document and return it post-update."""
        with _JSON_DB_LOCK:
            items = self._read()
            for item in items:
                if self._matches(item, filter_dict):
                    self._apply_update(item, update_dict)
                    self._write(items)
                    return json.loads(json.dumps(item, default=str))
            return None

    def delete_one(self, filter_dict):
        with _JSON_DB_LOCK:
            items = self._read()
            initial_len = len(items)
            items = [item for item in items if not self._matches(item, filter_dict)]
            deleted = initial_len - len(items)
            if deleted > 0:
                self._write(items)
            
        class DeleteResult:
            def __init__(self, deleted_count):
                self.deleted_count = deleted_count
        return DeleteResult(deleted)

    def delete_many(self, filter_dict):
        # Match MongoDB semantics: remove every matching document, not just the first.
        with _JSON_DB_LOCK:
            items = self._read()
            kept = [item for item in items if not self._matches(item, filter_dict)]
            deleted = len(items) - len(kept)
            if deleted > 0:
                self._write(kept)

        class DeleteResult:
            def __init__(self, deleted_count):
                self.deleted_count = deleted_count
        return DeleteResult(deleted)

    def count_documents(self, filter_dict=None):
        if filter_dict is None:
            filter_dict = {}
        return len(self.find(filter_dict))


class DatabaseWrapper:
    def __init__(self):
        self.use_mock = False
        self.client = None
        self.db = None
        
        force_mock = os.getenv("FORCE_MOCK_DB", "").lower() in ("true", "1")
        if force_mock:
            logger.info("FORCE_MOCK_DB is enabled. Bypassing MongoDB connection and using local mock JSON database.")
            self.use_mock = True
            return

        if MongoClient is None:
            if _is_production_env():
                raise RuntimeError(
                    "pymongo is not installed and APP_ENV/ENVIRONMENT indicates production; "
                    "refusing to fall back to the mock JSON database (silent data loss risk). "
                    "Install pymongo, or set FORCE_MOCK_DB=true to explicitly override."
                )
            logger.warning("pymongo is not installed. Falling back to mock JSON database.")
            self.use_mock = True
            return
            
        try:
            logger.info("Connecting to MongoDB at %s...", _mask_mongo_uri(MONGO_URI))
            self.client = MongoClient(
                MONGO_URI,
                appname="readymade-projects-api",
                maxPoolSize=MONGO_MAX_POOL_SIZE,
                minPoolSize=MONGO_MIN_POOL_SIZE,
                retryWrites=True,
                serverSelectionTimeoutMS=MONGO_SERVER_SELECTION_TIMEOUT_MS,
            )
            self.client.server_info() # Trigger connection attempt
            self.db = self.client[DB_NAME]
            logger.info("Connected to MongoDB successfully.")
        except (ServerSelectionTimeoutError, ConnectionFailure) as e:
            if _is_production_env():
                raise RuntimeError(
                    "MongoDB is unreachable and APP_ENV/ENVIRONMENT indicates production; "
                    "refusing to fall back to the mock JSON database (silent data loss risk). "
                    "Restore MongoDB connectivity, or set FORCE_MOCK_DB=true to explicitly override."
                ) from e
            logger.warning(f"MongoDB connection failed: {e}. Falling back to mock JSON database.")
            self.use_mock = True

    def get_collection(self, name):
        if self.use_mock:
            return JSONCollection(JSON_DB_FILE, name)
        else:
            return self.db[name]

    def ensure_indexes(self):
        if self.use_mock or self.db is None:
            return
        index_specs = {
            "users": [("email", True), ("role", False)],
            "auth_sessions": [("user_id", False), ("expires_at", False), ("revoked", False)],
            "password_resets": [("email", True), ("expires_at", False)],
            "audit_events": [("request_id", False), ("timestamp", False), ("actor", False)],
            "notifications": [("recipient", False), ("read", False), ("timestamp", False)],
            "courses": [("created_at", False), ("title", False)],
            "projects": [("created_at", False), ("category", False)],
            "requests": [("customer_email", False), ("status", False), ("created_at", False)],
        }
        for collection_name, fields in index_specs.items():
            collection = self.db[collection_name]
            for field_name, unique in fields:
                try:
                    collection.create_index(field_name, unique=unique, background=True)
                except Exception:
                    logger.exception("Failed to create MongoDB index %s.%s", collection_name, field_name)
                    if unique:
                        # A missing unique index silently allows duplicate
                        # accounts when gunicorn workers race the seed/insert
                        # path. Fail the boot instead of serving traffic on
                        # corrupted data integrity.
                        raise

# Global DB Instance
db_wrapper = DatabaseWrapper()

def get_db_collection(name):
    return db_wrapper.get_collection(name)
