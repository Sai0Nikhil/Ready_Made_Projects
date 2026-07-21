import os
import uuid
import json
import logging
from pymongo import MongoClient
from pymongo.errors import ServerSelectionTimeoutError, ConnectionFailure

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("Database")

MONGO_URI = os.getenv("MONGO_URI", "mongodb://mongodb:27017")
DB_NAME = os.getenv("MONGO_DB_NAME", "course_project_platform")
JSON_DB_FILE = os.path.join(os.path.dirname(__file__), "mock_db.json")

class JSONCollection:
    def __init__(self, db_file, name):
        self.db_file = db_file
        self.name = name
        self._ensure_db()

    def _ensure_db(self):
        if not os.path.exists(self.db_file):
            with open(self.db_file, "w") as f:
                json.dump({}, f)
        try:
            with open(self.db_file, "r") as f:
                data = json.load(f)
        except Exception:
            data = {}
        if self.name not in data:
            data[self.name] = []
            with open(self.db_file, "w") as f:
                json.dump(data, f, indent=4)

    def _read(self):
        self._ensure_db()
        try:
            with open(self.db_file, "r") as f:
                return json.load(f).get(self.name, [])
        except Exception:
            return []

    def _write(self, items):
        self._ensure_db()
        try:
            with open(self.db_file, "r") as f:
                data = json.load(f)
        except Exception:
            data = {}
        data[self.name] = items
        with open(self.db_file, "w") as f:
            json.dump(data, f, indent=4)

    def _matches(self, item, filter_dict):
        if not filter_dict:
            return True
        for k, v in filter_dict.items():
            if k == "_id":
                if str(item.get("_id")) != str(v):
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

    def update_one(self, filter_dict, update_dict):
        items = self._read()
        matched = False
        for item in items:
            if self._matches(item, filter_dict):
                if "$set" in update_dict:
                    for k, v in update_dict["$set"].items():
                        item[k] = v
                matched = True
                break
        if matched:
            self._write(items)
            
        class UpdateResult:
            def __init__(self, matched_count):
                self.matched_count = 1 if matched_count else 0
        return UpdateResult(matched)

    def delete_one(self, filter_dict):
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
            
        try:
            logger.info(f"Connecting to MongoDB at {MONGO_URI}...")
            # Set selection timeout to 2 seconds to fail-fast if offline
            self.client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=2000)
            self.client.server_info() # Trigger connection attempt
            self.db = self.client[DB_NAME]
            logger.info("Connected to MongoDB successfully.")
        except (ServerSelectionTimeoutError, ConnectionFailure) as e:
            logger.warning(f"MongoDB connection failed: {e}. Falling back to mock JSON database.")
            self.use_mock = True

    def get_collection(self, name):
        if self.use_mock:
            return JSONCollection(JSON_DB_FILE, name)
        else:
            return self.db[name]

# Global DB Instance
db_wrapper = DatabaseWrapper()

def get_db_collection(name):
    return db_wrapper.get_collection(name)
