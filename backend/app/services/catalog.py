from __future__ import annotations

import csv
import io
import threading
import time
from datetime import datetime
from typing import Any, Callable

from fastapi import HTTPException, status

from app.core.config import Settings
from app.db.repositories import BaseRepository, QueryOptions

_CACHE_MAX_ENTRIES = 256

# Spreadsheet column aliases -> canonical project field. Header cells are
# lower-cased and underscores are collapsed to spaces before matching, so
# "Project Title", "PROJECT_TITLE" and "project name" all map to "title".
_COLUMN_ALIASES: dict[str, str] = {
    "course": "course",
    "course name": "course",
    "program": "course",
    "program name": "course",
    "title": "title",
    "project": "title",
    "project title": "title",
    "project name": "title",
    "description": "description",
    "desc": "description",
    "details": "description",
    "category": "category",
    "category name": "category",
    "complexity": "base_complexity",
    "base complexity": "base_complexity",
}

_COMPLEXITY_LEVELS = ("low", "medium", "high")
_COURSE_DEFAULT_DESCRIPTION = "Projects listed under this course."
_COURSE_DEFAULT_DURATION = "Self-paced"


def _normalize_header(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip().lower().replace("_", " ")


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
        document = {
            "title": payload.title,
            "description": payload.description,
            "category": payload.category,
            "base_complexity": payload.base_complexity,
            "created_at": datetime.now().isoformat(),
        }
        # Optional course association so a single floated project can also be
        # grouped under a curriculum entry.
        if getattr(payload, "course", ""):
            document["course"] = payload.course.strip()
            course = self._course_by_title(document["course"])
            if course is not None:
                document["course_id"] = course["_id"]
        project_id = self.projects.create(document)
        self._invalidate_cache()
        return {"message": "Project floated successfully", "id": project_id}

    def delete_project(self, project_id: str):
        result = self.projects.delete(project_id)
        if getattr(result, "deleted_count", 0) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
        self._invalidate_cache()
        return {"message": "Project template deleted successfully"}

    def upload_projects(self, filename: str, content: bytes) -> dict[str, Any]:
        """Parse an .xlsx/.csv project list and bulk-create project templates.

        Each row is a project grouped under a course (matched to an existing
        curriculum entry by title, or auto-created if missing). The returned
        summary reports imports, skipped rows, and any courses that were
        created so the admin UI can surface a helpful confirmation.
        """
        rows = self._parse_project_rows(filename, content)
        summary: dict[str, Any] = {
            "imported": 0,
            "skipped": 0,
            "skipped_rows": [],
            "courses_created": [],
        }
        if not rows:
            summary["message"] = "No project rows found in the file."
            return summary

        course_map: dict[str, tuple[str, str]] = {}  # normalized name -> (id, stored title)
        now = datetime.now().isoformat()
        for raw in rows:
            row_number = raw.get("_row", 0)
            title = str(raw.get("title") or "").strip()
            course_name = str(raw.get("course") or "").strip()
            if not title or len(title) < 2:
                summary["skipped"] += 1
                summary["skipped_rows"].append({"row": row_number, "reason": "missing or too-short project title"})
                continue
            if not course_name:
                summary["skipped"] += 1
                summary["skipped_rows"].append({"row": row_number, "reason": "missing course"})
                continue

            normalized_course = course_name.lower()
            if normalized_course not in course_map:
                existing = self._course_by_title(course_name)
                if existing is None:
                    course_id = self.courses.create(
                        {
                            "title": course_name,
                            "description": _COURSE_DEFAULT_DESCRIPTION,
                            "duration": _COURSE_DEFAULT_DURATION,
                            "tags": [],
                            "created_at": now,
                        }
                    )
                    course_map[normalized_course] = (course_id, course_name)
                    summary["courses_created"].append(course_name)
                else:
                    course_map[normalized_course] = (existing["_id"], existing["title"])
            course_id, stored_course = course_map[normalized_course]

            category = str(raw.get("category") or "").strip() or "General"
            complexity = str(raw.get("base_complexity") or "medium").strip().lower()
            if complexity not in _COMPLEXITY_LEVELS:
                complexity = "medium"
            description = str(raw.get("description") or "").strip() or f"Standard {category.lower()} project under {stored_course}."

            self.projects.create(
                {
                    "title": title,
                    "description": description,
                    "category": category,
                    "base_complexity": complexity,
                    "course": stored_course,
                    "course_id": course_id,
                    "created_at": now,
                }
            )
            summary["imported"] += 1

        self._invalidate_cache()
        summary["message"] = f"Uploaded {summary['imported']} project(s)."
        return summary

    def _course_by_title(self, title: str) -> dict[str, Any] | None:
        """Case-insensitive course lookup by exact title across both stores."""
        normalized = (title or "").strip().lower()
        if not normalized:
            return None
        courses, _ = self.courses.find_many(
            {}, QueryOptions(page=1, page_size=500, sort_by="title", sort_order="asc")
        )
        for course in courses:
            if (course.get("title") or "").strip().lower() == normalized:
                return course
        return None

    def _parse_project_rows(self, filename: str, content: bytes) -> list[dict[str, Any]]:
        name = (filename or "").lower()
        if name.endswith(".csv"):
            return self._parse_csv(content)
        if name.endswith(".xlsx") or name.endswith(".xlsm"):
            return self._parse_xlsx(content)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Please upload a .xlsx or .csv file.",
        )

    def _parse_csv(self, content: bytes) -> list[dict[str, Any]]:
        try:
            text = content.decode("utf-8-sig", errors="replace")
        except Exception:
            text = content.decode("latin-1", errors="replace")
        rows: list[dict[str, Any]] = []
        header: list[str] | None = None
        for index, raw_row in enumerate(csv.reader(io.StringIO(text)), start=1):
            row = [str(cell or "").strip() for cell in raw_row]
            if not any(row):
                continue
            if header is None:
                header = [_normalize_header(cell) for cell in row]
                continue
            rows.append(self._row_to_record(header, row, index))
        return rows

    def _parse_xlsx(self, content: bytes) -> list[dict[str, Any]]:
        try:
            import openpyxl  # noqa: PLC0415 - heavy, lazy import
        except ImportError:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Excel (.xlsx) support is not installed on the server.",
            )
        try:
            workbook = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not read the Excel file. Please upload a valid .xlsx workbook.",
            )
        try:
            sheet = workbook.active
            rows: list[dict[str, Any]] = []
            header: list[str] | None = None
            for index, raw_row in enumerate(sheet.iter_rows(values_only=True), start=1):
                row = [str(cell).strip() if cell is not None else "" for cell in raw_row]
                if not any(row):
                    continue
                if header is None:
                    header = [_normalize_header(cell) for cell in row]
                    continue
                rows.append(self._row_to_record(header, row, index))
            return rows
        finally:
            workbook.close()

    @staticmethod
    def _row_to_record(header: list[str], row: list[str], row_number: int) -> dict[str, Any]:
        padded = row + [""] * (len(header) - len(row))
        record = {
            _COLUMN_ALIASES.get(column, column): (padded[index] if index < len(padded) else "")
            for index, column in enumerate(header)
        }
        record["_row"] = row_number
        return record
