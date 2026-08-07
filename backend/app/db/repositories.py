from __future__ import annotations

from dataclasses import dataclass
from math import ceil
import re
from typing import Any, Iterable, Optional

try:
    from bson import ObjectId
except Exception:  # pragma: no cover - optional dependency in some environments
    ObjectId = None

try:
    from pymongo import ReturnDocument
except Exception:  # pragma: no cover - optional dependency in some environments
    ReturnDocument = None

from database import db_wrapper, get_db_collection


SORT_FIELD_PATTERN = re.compile(r"^[A-Za-z0-9_]+$")


@dataclass(frozen=True)
class QueryOptions:
    page: int = 1
    page_size: int = 20
    sort_by: str = "created_at"
    sort_order: str = "desc"
    search: Optional[str] = None
    status: Optional[str] = None

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


def serialize_document(document: Any):
    if not document:
        return document
    if isinstance(document, list):
        return [serialize_document(item) for item in document]
    document_copy = dict(document)
    if "_id" in document_copy:
        document_copy["_id"] = str(document_copy["_id"])
    return document_copy


def get_id_filter(identifier: str):
    if ObjectId is not None:
        try:
            return {"$or": [{"_id": ObjectId(identifier)}, {"_id": identifier}]}
        except Exception:
            return {"_id": identifier}
    return {"_id": identifier}


class BaseRepository:
    def __init__(self, collection_name: str):
        self.collection_name = collection_name

    @property
    def collection(self):
        return get_db_collection(self.collection_name)

    def find_one(self, filter_dict: dict[str, Any] | None = None, session: Any | None = None):
        return serialize_document(self.collection.find_one(filter_dict or {}))

    def find_many(self, filter_dict: dict[str, Any] | None = None, options: QueryOptions | None = None, search_fields: Iterable[str] | None = None):
        options = options or QueryOptions()
        filter_dict = filter_dict or {}
        sort_by = options.sort_by if SORT_FIELD_PATTERN.match(options.sort_by) else "created_at"

        if not getattr(db_wrapper, "use_mock", True):
            mongo_filter = dict(filter_dict)
            if options.status:
                mongo_filter["status"] = options.status
            if options.search and search_fields:
                escaped_search = re.escape(options.search.strip())
                mongo_filter["$or"] = [{field: {"$regex": escaped_search, "$options": "i"}} for field in search_fields]

            total_items = self.collection.count_documents(mongo_filter)
            total_pages = max(1, ceil(total_items / options.page_size)) if options.page_size else 1
            direction = 1 if options.sort_order.lower() == "asc" else -1
            cursor = (
                self.collection.find(mongo_filter)
                .sort(sort_by, direction)
                .skip(options.offset)
                .limit(options.page_size)
            )
            return serialize_document(list(cursor)), {
                "page": options.page,
                "page_size": options.page_size,
                "total_items": total_items,
                "total_pages": total_pages,
                "sort_by": sort_by,
                "sort_order": options.sort_order,
            }

        items = list(self.collection.find(filter_dict))

        if options.status:
            items = [item for item in items if str(item.get("status", "")).lower() == options.status.lower()]

        if options.search and search_fields:
            search_value = options.search.strip().lower()
            items = [
                item
                for item in items
                if any(search_value in str(item.get(field, "")).lower() for field in search_fields)
            ]

        reverse = options.sort_order.lower() != "asc"
        items.sort(key=lambda item: item.get(sort_by) or "", reverse=reverse)

        total_items = len(items)
        start_index = options.offset
        end_index = start_index + options.page_size
        page_items = items[start_index:end_index]
        total_pages = max(1, ceil(total_items / options.page_size)) if options.page_size else 1

        return serialize_document(page_items), {
            "page": options.page,
            "page_size": options.page_size,
            "total_items": total_items,
            "total_pages": total_pages,
            "sort_by": sort_by,
            "sort_order": options.sort_order,
        }

    def create(self, document: dict[str, Any], session: Any | None = None):
        if session is not None:
            try:
                result = self.collection.insert_one(document, session=session)
            except TypeError:
                result = self.collection.insert_one(document)
        else:
            result = self.collection.insert_one(document)
        return str(result.inserted_id)

    def update(self, identifier: str, update_data: dict[str, Any], session: Any | None = None):
        if session is not None:
            try:
                return self.collection.update_one(get_id_filter(identifier), {"$set": update_data}, session=session)
            except TypeError:
                return self.collection.update_one(get_id_filter(identifier), {"$set": update_data})
        return self.collection.update_one(get_id_filter(identifier), {"$set": update_data})

    def update_many(self, filter_dict: dict[str, Any], update_data: dict[str, Any], session: Any | None = None):
        if session is not None:
            try:
                return self.collection.update_many(filter_dict, {"$set": update_data}, session=session)
            except TypeError:
                return self.collection.update_many(filter_dict, {"$set": update_data})
        return self.collection.update_many(filter_dict, {"$set": update_data})

    def increment(self, identifier: str, field: str, amount: int = 1, session: Any | None = None):
        """Atomically increment a numeric field.

        Backed by MongoDB's $inc (atomic server-side) or the mock store's
        lock-serialized read-modify-write, so concurrent increments are not lost.
        """
        update = {"$inc": {field: amount}}
        if session is not None:
            try:
                return self.collection.update_one(get_id_filter(identifier), update, session=session)
            except TypeError:
                return self.collection.update_one(get_id_filter(identifier), update)
        return self.collection.update_one(get_id_filter(identifier), update)

    def find_one_and_update(self, filter_dict: dict[str, Any], update: dict[str, Any], session: Any | None = None):
        """Atomically update one document and return it AFTER the update.

        Single atomic operation on MongoDB; lock-serialized on the mock store.
        Use this instead of a read-modify-write pair where the read result
        drives the next decision (e.g. threshold checks).
        """
        if session is not None:
            try:
                result = self.collection.find_one_and_update(
                    filter_dict, update, return_document=ReturnDocument.AFTER, session=session
                )
                return serialize_document(result)
            except TypeError:
                pass
        if ReturnDocument is not None and not getattr(db_wrapper, "use_mock", True):
            result = self.collection.find_one_and_update(filter_dict, update, return_document=ReturnDocument.AFTER)
        else:
            result = self.collection.find_one_and_update(filter_dict, update)
        return serialize_document(result)

    def delete(self, identifier: str, session: Any | None = None):
        if session is not None:
            try:
                return self.collection.delete_one(get_id_filter(identifier), session=session)
            except TypeError:
                return self.collection.delete_one(get_id_filter(identifier))
        return self.collection.delete_one(get_id_filter(identifier))

    def delete_many(self, filter_dict: dict[str, Any], session: Any | None = None):
        if session is not None:
            try:
                return self.collection.delete_many(filter_dict, session=session)
            except TypeError:
                return self.collection.delete_many(filter_dict)
        return self.collection.delete_many(filter_dict)

    def delete_expired(self, field: str, cutoff_iso: str) -> int:
        """Delete documents whose ISO-8601 `field` is earlier than `cutoff_iso`."""
        result = self.collection.delete_many({field: {"$lt": cutoff_iso}})
        return int(getattr(result, "deleted_count", 0))

    def count(self, filter_dict: dict[str, Any] | None = None) -> int:
        return int(self.collection.count_documents(filter_dict or {}))
