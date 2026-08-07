from __future__ import annotations

import threading
import time
from datetime import datetime
from typing import Any, Callable

from fastapi import HTTPException, status

from app.core.config import Settings
from app.db.repositories import BaseRepository, QueryOptions

_CACHE_MAX_ENTRIES = 256


class CatalogService:
    """Course/project catalog with a small in-process TTL cache for listings.

    List endpoints are read-heavy and change only on admin writes, so a short
    TTL bounds staleness while writes invalidate eagerly. The cache is
    per-process; multi-instance deployments should use a shared cache.
    """

    def __init__(self, settings: Settings):
        self.settings = settings
        self.courses = BaseRepository("courses")
        self.projects = BaseRepository("projects")
        self._cache: dict[tuple, tuple[float, Any]] = {}
        self._cache_lock = threading.Lock()

    def _cache_key(self, kind: str, options: QueryOptions) -> tuple:
        return (
            kind,
            options.page,
            options.page_size,
            options.sort_by,
            options.sort_order,
            (options.search or "").strip().lower(),
            (options.status or "").lower(),
        )

    def _cached_list(self, key: tuple, loader: Callable[[], Any]):
        ttl = self.settings.catalog_cache_ttl_seconds
        if ttl <= 0:
            return loader()
        now = time.monotonic()
        with self._cache_lock:
            hit = self._cache.get(key)
            if hit is not None and now - hit[0] < ttl:
                return hit[1]
        value = loader()
        with self._cache_lock:
            if len(self._cache) >= _CACHE_MAX_ENTRIES:
                self._cache.clear()
            self._cache[key] = (now, value)
        return value

    def _invalidate_cache(self) -> None:
        with self._cache_lock:
            self._cache.clear()

    def list_courses(self, options: QueryOptions):
        return self._cached_list(
            self._cache_key("courses", options),
            lambda: self.courses.find_many({}, options, search_fields=("title", "description", "duration")),
        )

    def create_course(self, payload):
        course_id = self.courses.create(
            {
                "title": payload.title,
                "description": payload.description,
                "duration": payload.duration,
                "tags": payload.tags,
                "created_at": datetime.now().isoformat(),
            }
        )
        self._invalidate_cache()
        return {"message": "Course added successfully", "id": course_id}

    def delete_course(self, course_id: str):
        result = self.courses.delete(course_id)
        if getattr(result, "deleted_count", 0) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Course not found")
        self._invalidate_cache()
        return {"message": "Course deleted successfully"}

    def list_projects(self, options: QueryOptions):
        return self._cached_list(
            self._cache_key("projects", options),
            lambda: self.projects.find_many({}, options, search_fields=("title", "description", "category", "base_complexity")),
        )

    def create_project(self, payload):
        project_id = self.projects.create(
            {
                "title": payload.title,
                "description": payload.description,
                "category": payload.category,
                "base_complexity": payload.base_complexity,
                "created_at": datetime.now().isoformat(),
            }
        )
        self._invalidate_cache()
        return {"message": "Project floated successfully", "id": project_id}

    def delete_project(self, project_id: str):
        result = self.projects.delete(project_id)
        if getattr(result, "deleted_count", 0) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
        self._invalidate_cache()
        return {"message": "Project template deleted successfully"}
