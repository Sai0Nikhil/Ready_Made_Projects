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
            "admin_final_price": 0.0,
            "status": "requested",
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
            "Please check the admin control panel to submit your final price bid."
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

    def send_final_price_estimate(self, request_id: str, price: float, background_tasks: BackgroundTasks | None = None):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc.get("status") not in ("requested", "negotiating", "offered"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot send a price offer for a request in its current state.")

        if request_doc.get("status") == "offered":
            # An offer is already on the customer's screen. Queue the revision
            # instead of overwriting the standing price, so a later "accept"
            # always binds the price the customer actually saw (no silent swap).
            self.requests.update(request_id, {"pending_offer_price": float(price)})
            return {"message": "Revised price recorded as pending; it will take effect after the customer responds to the current offer"}

        self.requests.update(request_id, {"admin_final_price": float(price), "status": "offered", "pending_offer_price": None})
        self.notifications.create_in_app_notification(
            recipient=request_doc["customer_email"],
            title="Price Estimate Received",
            message=f"The admin has proposed a final price of ₹{price:.2f} for your project '{request_doc['project_title']}'.",
            session=None,
        )

        email_body = (
            f"Hello {request_doc['customer_name']},\n\n"
            f"The admin has proposed a final price of ₹{price:.2f} for your project '{request_doc['project_title']}'.\n\n"
            "Please go to your dashboard to review, accept, or counter-offer/negotiate this price."
        )
        if background_tasks:
            background_tasks.add_task(
                self.notifications.send_email_notification,
                request_doc["customer_email"],
                f"Price Proposed: {request_doc['project_title']}",
                email_body,
            )
        else:
            self.notifications.send_email_notification(request_doc["customer_email"], f"Price Proposed: {request_doc['project_title']}", email_body)
        return {"message": "Price estimate updated and sent to customer"}

    def respond_to_estimate(self, request_id: str, payload, current_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc["customer_email"] != current_user.get("email"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to respond to this request")
        if request_doc.get("status") != "offered":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No pending price offer to respond to for this request.")

        action = payload.action.lower()
        pending_offer = request_doc.get("pending_offer_price")
        if action == "accept":
            new_status = "approved"
            # Bind the price that was on screen; record (and drop) any revision
            # the admin queued while the customer was deciding.
            update_data = {"status": new_status, "agreed_price": float(request_doc["admin_final_price"]), "pending_offer_price": None}
            if pending_offer is not None:
                update_data["superseded_offer_price"] = float(pending_offer)
            notify_msg = f"Customer '{request_doc['customer_name']}' accepted the estimate of ₹{request_doc['admin_final_price']:.2f}."
            email_body = (
                f"Hello Admin,\n\n"
                f"Customer {request_doc['customer_name']} accepted the estimate of ₹{request_doc['admin_final_price']:.2f} for '{request_doc['project_title']}'.\n\n"
                "Please verify their payment and click 'Verify & Start Project' in your admin panel."
            )
        elif action == "reject":
            new_status = "rejected"
            update_data = {"status": new_status, "pending_offer_price": None}
            notify_msg = f"Customer '{request_doc['customer_name']}' rejected the estimate of ₹{request_doc['admin_final_price']:.2f}."
            email_body = (
                f"Hello Admin,\n\n"
                f"Customer {request_doc['customer_name']} rejected the estimate of ₹{request_doc['admin_final_price']:.2f} for '{request_doc['project_title']}'."
            )
        else:
            new_status = "negotiating"
            update_data = {
                "status": new_status,
                "counter_price": float(payload.counter_price or 0.0),
                "negotiation_message": payload.message or "",
            }
            if pending_offer is not None:
                # The customer's counter closes the old round; the queued admin
                # revision becomes the standing offer for the next one.
                update_data["admin_final_price"] = float(pending_offer)
                update_data["pending_offer_price"] = None
            notify_msg = (
                f"Customer '{request_doc['customer_name']}' wants to negotiate. Counter Offer: ₹{float(payload.counter_price or 0.0):.2f}. Message: {payload.message or ''}"
            )
            email_body = (
                f"Hello Admin,\n\n"
                f"Customer {request_doc['customer_name']} proposed a counter price of ₹{float(payload.counter_price or 0.0):.2f} for '{request_doc['project_title']}'.\n"
                f"Message: {payload.message or ''}\n\n"
                "Go to your Admin dashboard to send a revised price estimate."
            )

        self.requests.update(request_id, update_data)
        self.notifications.create_in_app_notification(recipient="admin", title=f"Offer Response - {new_status.capitalize()}", message=notify_msg, session=None)
        if background_tasks:
            background_tasks.add_task(self.notifications.send_email_notification, self.settings.admin_email, f"Offer Response: {request_doc['project_title']}", email_body)
        else:
            self.notifications.send_email_notification(self.settings.admin_email, f"Offer Response: {request_doc['project_title']}", email_body)
        return {"message": f"Response recorded as {new_status}"}

    def start_project_development(self, request_id: str, current_user: dict[str, Any], background_tasks: BackgroundTasks | None = None):
        request_doc = self.requests.find_one(get_id_filter(request_id))
        if not request_doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
        if request_doc["status"] != "approved":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot start project before customer approval/payment.")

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
