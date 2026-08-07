from __future__ import annotations

import logging
import smtplib
from datetime import datetime
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any

from fastapi import HTTPException, status

from app.core.config import Settings
from app.db.repositories import BaseRepository, QueryOptions, get_id_filter

logger = logging.getLogger("backend.notifications")


class NotificationService:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.notifications = BaseRepository("notifications")
        self.users = BaseRepository("users")
        self.logger = logging.getLogger("backend.notifications")

    def create_in_app_notification(self, recipient: str, title: str, message: str, session: Any | None = None) -> str:
        notification_id = self.notifications.create(
            {
                "recipient": recipient,
                "title": title,
                "message": message,
                "timestamp": datetime.now().isoformat(),
                "read": False,
            },
            session=session,
        )
        return notification_id

    def _send_simulated_email(self, recipient: str, subject: str, message: str):
        log_entry = (
            f"[{datetime.now().isoformat()}] TO: {recipient}\n"
            f"SUBJECT: {subject}\nCONTENT:\n{message}\n{'-' * 60}\n"
        )
        logger.info("Simulated email queued for %s", recipient)
        with open(self.settings.email_log_file, "a", encoding="utf-8") as handle:
            handle.write(log_entry)

    def _fallback_to_simulated_email(self, recipient: str, subject: str, body: str, reason: str):
        # The simulated mailbox writes the full message — including password
        # reset codes — to a plaintext file. That is a development convenience
        # only; in production a failed/unconfigured SMTP must fail loudly
        # instead of persisting live credentials to disk.
        if self.settings.is_production:
            logger.error("Email to %s dropped in production: %s", recipient, reason)
            return
        self._send_simulated_email(recipient, subject, body)

    def send_email_notification(self, recipient: str, subject: str, body: str):
        if not self.settings.smtp_user or not self.settings.smtp_password:
            self._fallback_to_simulated_email(recipient, subject, body, "SMTP is not configured")
            return

        msg = MIMEMultipart()
        msg["From"] = self.settings.smtp_user
        msg["To"] = recipient
        msg["Subject"] = " ".join(str(subject).splitlines())
        msg.attach(MIMEText(body, "plain", "utf-8"))

        last_error: Exception | None = None
        for attempt in range(2):
            try:
                with smtplib.SMTP(self.settings.smtp_host, self.settings.smtp_port, timeout=10) as server:
                    server.starttls()
                    server.login(self.settings.smtp_user, self.settings.smtp_password)
                    server.sendmail(self.settings.smtp_user, recipient, msg.as_string())
                logger.info("SMTP email sent to %s", recipient)
                return
            except Exception as exc:
                last_error = exc
                logger.warning("SMTP delivery attempt %s failed for %s: %s", attempt + 1, recipient, exc)

        logger.error("SMTP email failed after retries: %s.", last_error)
        self._fallback_to_simulated_email(recipient, subject, body, f"SMTP delivery failed: {last_error}")

    def list_notifications(self, recipient: str, page: int, page_size: int, sort_by: str, sort_order: str):
        # Notification documents use "timestamp"; the generic list default "created_at"
        # does not exist on this collection, so map it instead of sorting twice.
        sort_field = "timestamp" if sort_by == "created_at" else sort_by
        return self.notifications.find_many(
            {"recipient": recipient},
            QueryOptions(page=page, page_size=page_size, sort_by=sort_field, sort_order=sort_order),
        )

    def mark_read(self, notif_id: str, current_user: dict[str, Any]):
        notification = self.notifications.find_one(get_id_filter(notif_id))
        if not notification:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
        if current_user.get("role") != "admin" and notification.get("recipient") != current_user.get("email"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to update this notification")

        result = self.notifications.update(notif_id, {"read": True})
        if getattr(result, "matched_count", 0) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
        return {"message": "Notification marked as read"}
