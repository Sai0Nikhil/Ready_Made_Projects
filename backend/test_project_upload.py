from __future__ import annotations

import io
import time
import unittest

import openpyxl
from fastapi.testclient import TestClient

from main import app
from app.core.security import hash_password
from database import get_db_collection

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _xlsx_bytes(rows):
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    workbook.close()
    return buffer.getvalue()


class ProjectUploadTests(unittest.TestCase):
    """Admin Excel/CSV project-list upload + customer-request deletion."""

    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.ts = int(time.time() * 1000)
        admin_email = f"upload_admin_{cls.ts}@example.com"
        users = get_db_collection("users")
        if not users.find_one({"email": admin_email}):
            users.insert_one(
                {
                    "email": admin_email,
                    "name": "Upload Admin",
                    "role": "admin",
                    "password": hash_password("AdminPass123!"),
                    "created_at": "2026-08-06T00:00:00",
                }
            )
        login = cls.client.post("/api/auth/login", json={"email": admin_email, "password": "AdminPass123!"})
        assert login.status_code == 200
        cls.admin_token = login.json()["access_token"]
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}

    def _upload(self, filename, content, mime):
        return self.client.post(
            "/api/projects/upload",
            files={"file": (filename, content, mime)},
            headers=self.admin_headers,
        )

    def test_xlsx_upload_creates_projects_and_auto_creates_course(self):
        name = f"ML Core {self.ts}"
        rows = [
            ["Course", "Title", "Description", "Category", "Complexity"],
            [name, "Sales Forecast", "Forecast store sales", "Machine Learning", "medium"],
            [name, "Churn Model", "Predict customer churn", "Machine Learning", "high"],
        ]
        resp = self._upload("projects.xlsx", _xlsx_bytes(rows), XLSX_MIME)
        self.assertEqual(resp.status_code, 201)
        payload = resp.json()["data"]
        self.assertEqual(payload["imported"], 2)
        self.assertEqual(payload["skipped"], 0)
        self.assertIn(name, payload["courses_created"])

        listing = self.client.get("/api/projects").json()["data"]["items"]
        created = [p for p in listing if p.get("course") == name]
        self.assertEqual(len(created), 2)
        for project in created:
            self.assertEqual(project["course"], name)
            self.assertTrue(project.get("course_id"))
            self.assertIn(project["base_complexity"], ("low", "medium", "high"))

        course_listing = self.client.get("/api/courses").json()["data"]["items"]
        self.assertTrue(any(c["title"] == name for c in course_listing))

    def test_csv_upload_creates_projects(self):
        name = f"CSV Web {self.ts}"
        csv_content = (
            "Course,Title,Description\n"
            f"{name},Portfolio Site,Build a personal portfolio\n"
            f"{name},Landing Page,Responsive marketing page\n"
        ).encode("utf-8")
        resp = self._upload("projects.csv", csv_content, "text/csv")
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.json()["data"]["imported"], 2)

    def test_upload_links_to_existing_course_without_duplicating(self):
        name = f"Existing Course {self.ts}"
        created = self.client.post(
            "/api/courses",
            json={"title": name, "description": "Already exists", "duration": "6 weeks", "tags": []},
            headers=self.admin_headers,
        )
        self.assertEqual(created.status_code, 201)
        rows = [["Course", "Title", "Description"], [name, "Linked Project", "Some description"]]
        resp = self._upload("projects.xlsx", _xlsx_bytes(rows), XLSX_MIME)
        self.assertEqual(resp.status_code, 201)
        payload = resp.json()["data"]
        self.assertEqual(payload["imported"], 1)
        self.assertEqual(payload["courses_created"], [])
        course_listing = self.client.get("/api/courses").json()["data"]["items"]
        matches = [c for c in course_listing if c["title"] == name]
        self.assertEqual(len(matches), 1, "course must not be created twice")

    def test_upload_skips_invalid_rows(self):
        rows = [
            ["Course", "Title", "Description"],
            ["Some Course", "Valid Project", "A valid description"],
            ["Some Course", "", "Missing title"],
            ["", "No course here", "Description"],
        ]
        resp = self._upload("projects.xlsx", _xlsx_bytes(rows), XLSX_MIME)
        self.assertEqual(resp.status_code, 201)
        payload = resp.json()["data"]
        self.assertEqual(payload["imported"], 1)
        self.assertEqual(payload["skipped"], 2)
        self.assertEqual(len(payload["skipped_rows"]), 2)

    def test_upload_rejects_non_admin(self):
        resp = self.client.post(
            "/api/projects/upload",
            files={"file": ("projects.xlsx", _xlsx_bytes([["Course", "Title", "Description"]]), XLSX_MIME)},
        )
        self.assertIn(resp.status_code, (401, 403))

    def test_upload_rejects_unsupported_extension(self):
        resp = self._upload("data.txt", b"Course,Title", "text/plain")
        self.assertEqual(resp.status_code, 400)

    def test_upload_rejects_oversized_file(self):
        huge = b"x" * (5 * 1024 * 1024 + 1)
        resp = self._upload("projects.csv", huge, "text/csv")
        self.assertEqual(resp.status_code, 413)

    def test_delete_request_admin_only(self):
        requests_coll = get_db_collection("requests")
        doc = {
            "project_id": None,
            "project_title": f"Delete Me {self.ts}",
            "customer_name": "Ghost",
            "customer_email": "ghost@example.com",
            "specs": {"colors": "blue", "features": [], "num_pages": 1, "urgency": "standard", "custom_requirements": ""},
            "status": "requested",
            "payment_status": "unverified",
            "created_at": "2026-08-06T00:00:00",
        }
        request_id = requests_coll.insert_one(doc).inserted_id

        denied = self.client.delete(f"/api/requests/{request_id}")
        self.assertIn(denied.status_code, (401, 403))

        ok = self.client.delete(f"/api/requests/{request_id}", headers=self.admin_headers)
        self.assertEqual(ok.status_code, 200)
        self.assertIsNone(requests_coll.find_one({"project_title": f"Delete Me {self.ts}"}))

        missing = self.client.delete(f"/api/requests/{request_id}", headers=self.admin_headers)
        self.assertEqual(missing.status_code, 404)


if __name__ == "__main__":
    unittest.main()
