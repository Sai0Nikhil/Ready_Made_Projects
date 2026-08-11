from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from fastapi import BackgroundTasks, HTTPException, status

from app.core.config import Settings
from app.core.security import normalize_email
from app.db.repositories import BaseRepository, QueryOptions, get_id_filter
from app.db.transactions import mongo_transaction
from app.services.notifications import NotificationService
from app.services.pricing import PricingService


class RequestService:
    def __init__(self, settings: Settings, pricing: PricingService, notifications: NotificationService):
        self.settings = settings
        self.pricing = pricing
        self.notifications = notifications
        self.requests = BaseRepository("requests")
        self.projects = BaseRepository("projects")

    def list_requests(self, current_user: dict[str, Any], options: QueryOptions):
        filter_dict = {} if current_user.get("role") == "admin" else {"customer_email": current_user["email"]}
        return self.requests.find_many(filter_dict, options, search_fields=("project_title", "customer_name", "customer_email", "status"))

    def get_request_by_id(self, request_id: str, current_user: dict[str, Any]):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if current_user.get("role") != "admin" and request_doc.get("customer_email") != current_user.get("email"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to inspect this request")
        return request_doc

    def delete_request(self, request_id: str, current_user: dict[str, Any]):
        """Permanently remove a customer request. Admin-only, with a confirmation
        in the UI; used to prune spam/duplicate orders or clean up test data."""
        if current_user.get("role") != "admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required")
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        self.requests.delete(request_id)
        return {"message": "Customer request deleted successfully"}

    def submit_project_request(self, payload, current_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        complexity = "medium"
        if payload.project_id:
            project = self.projects.find_one(get_id_filter(payload.project_id))
            if project:
                complexity = project.get("base_complexity", "medium")

        customer_email = current_user.get("email") or normalize_email(payload.customer_email)
        customer_name = current_user.get("name") or payload.customer_name
        ml_price = self.pricing.estimate(
            complexity=complexity,
            num_features=payload.specs.num_features,
            colors=payload.specs.colors,
            num_pages=payload.specs.num_pages,
            urgency=payload.specs.urgency,
            color_type=payload.specs.color_type,
        )

        request_doc = {
            "project_id": payload.project_id,
            "project_title": payload.project_title,
            "customer_name": customer_name,
            "customer_email": customer_email,
            "specs": payload.specs.model_dump(),
            "ml_estimated_price": ml_price,
            "status": "requested",
            "payment_status": "unverified",
            "created_at": datetime.now().isoformat(),
        }

        with mongo_transaction() as session:
            request_id = self.requests.create(request_doc, session=session)
            self.notifications.create_in_app_notification(
                recipient="admin",
                title="New Project Request",
                message=f"Customer '{customer_name}' ({customer_email}) requested project '{payload.project_title}'.",
                session=session,
            )

        email_body = (
            f"Hello Admin,\n\n"
            f"A new project request has been submitted by {customer_name} ({customer_email}).\n"
            f"Project: {payload.project_title}\n"
            f"Specs:\n"
            f"  - Colors: {payload.specs.colors}\n"
            f"  - Pages: {payload.specs.num_pages}\n"
            f"  - Features: {', '.join(payload.specs.features)} ({payload.specs.num_features} total)\n"
            f"  - Urgency: {payload.specs.urgency}\n"
            f"  - Custom notes: {payload.specs.custom_requirements}\n\n"
            f"RandomForest Suggested Price: ₹{ml_price:.2f}\n\n"
            "The customer has been redirected to WhatsApp. Contact them there to "
            "negotiate the final price, share payment instructions, and agree on a "
            "delivery timeline. Once their payment arrives, verify it in the admin "
            "control panel before starting development."
        )
        if background_tasks:
            background_tasks.add_task(
                self.notifications.send_email_notification,
                self.settings.admin_email,
                f"New Project Request: {payload.project_title}",
                email_body,
            )
        else:
            self.notifications.send_email_notification(self.settings.admin_email, f"New Project Request: {payload.project_title}", email_body)

        return {"message": "Project request submitted", "id": request_id, "ml_estimated_price": ml_price}

    def verify_payment(self, request_id: str, price: float | None, admin_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        """Manually mark a request's payment as verified.

        There is no payment gateway: the customer pays through whatever channel
        the admin shares on WhatsApp, and only an authenticated admin may record
        that the money actually arrived. ``price`` optionally records the final
        amount agreed during the WhatsApp negotiation.
        """
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc.get("payment_status") == "verified":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payment is already verified for this request.")
        # Legacy "approved" requests (customer accepted a pre-WhatsApp offer,
        # payment not yet verified) stay actionable without a data migration.
        if request_doc.get("status") not in ("requested", "approved"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot verify payment for a request in its current state.")

        update_data = {
            "payment_status": "verified",
            "payment_verified_at": datetime.now().isoformat(),
            "payment_verified_by": admin_user.get("email", ""),
        }
        if price is not None:
            update_data["agreed_price"] = float(price)
        self.requests.update(request_id, update_data)

        self.notifications.create_in_app_notification(
            recipient=request_doc["customer_email"],
            title="Payment Verified",
            message=f"Your payment for '{request_doc['project_title']}' has been verified. Work will begin shortly.",
            session=None,
        )

        email_body = (
            f"Hello {request_doc['customer_name']},\n\n"
            f"We have manually verified your payment for the project '{request_doc['project_title']}'.\n\n"
            "Development will begin shortly. You can track progress from your dashboard."
        )
        if background_tasks:
            background_tasks.add_task(
                self.notifications.send_email_notification,
                request_doc["customer_email"],
                f"Payment Verified: {request_doc['project_title']}",
                email_body,
            )
        else:
            self.notifications.send_email_notification(request_doc["customer_email"], f"Payment Verified: {request_doc['project_title']}", email_body)
        return {"message": "Payment marked as verified"}

    def start_project_development(self, request_id: str, current_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc.get("payment_status") != "verified":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot start project before payment is verified.")

        started_at = datetime.now()
        due_at = started_at + timedelta(days=self.settings.request_delivery_days)
        self.requests.update(
            request_id,
            {
                "status": "started",
                "started_at": started_at.isoformat(),
                "delivery_due_at": due_at.isoformat(),
            },
        )

        self.notifications.create_in_app_notification(
            recipient=request_doc["customer_email"],
            title="Project Development Started!",
            message=f"Work has started on your project '{request_doc['project_title']}'. Delivery due: {due_at.strftime('%Y-%m-%d %H:%M')}.",
            session=None,
        )

        email_body = (
            f"Hello {request_doc['customer_name']},\n\n"
            f"Great news! Your payment has been verified, and we have started working on your project '{request_doc['project_title']}'.\n\n"
            f"Estimated Delivery Time: {due_at.strftime('%A, %b %d, %Y %I:%M %p')}\n\n"
            "You can track the progress and timeline live from your dashboard."
        )
        if background_tasks:
            background_tasks.add_task(self.notifications.send_email_notification, request_doc["customer_email"], f"Development Started: {request_doc['project_title']}", email_body)
        else:
            self.notifications.send_email_notification(request_doc["customer_email"], f"Development Started: {request_doc['project_title']}", email_body)
        return {"message": "Project development started", "delivery_due_at": due_at.isoformat()}

    def deliver_project(self, request_id: str, current_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc.get("status") != "started":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot deliver a project that has not been started.")

        delivered_at = datetime.now()
        self.requests.update(request_id, {"status": "delivered", "delivered_at": delivered_at.isoformat()})
        self.notifications.create_in_app_notification(
            recipient=request_doc["customer_email"],
            title="Project Delivered!",
            message=f"Your project '{request_doc['project_title']}' has been delivered!",
            session=None,
        )

        email_body = (
            f"Hello {request_doc['customer_name']},\n\n"
            f"We are thrilled to announce that your project '{request_doc['project_title']}' has been completed and delivered!\n\n"
            "Please check your dashboard to review details."
        )
        if background_tasks:
            background_tasks.add_task(self.notifications.send_email_notification, request_doc["customer_email"], f"Project Delivered: {request_doc['project_title']}", email_body)
        else:
            self.notifications.send_email_notification(request_doc["customer_email"], f"Project Delivered: {request_doc['project_title']}", email_body)
        return {"message": "Project marked as delivered"}
