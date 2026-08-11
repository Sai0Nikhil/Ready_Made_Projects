from __future__ import annotations

from datetime import date

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, Request, UploadFile, status

from app.core.config import get_settings
from app.core.dependencies import get_admin_user, get_current_user, get_services
from app.schemas import (
    AdhocEstimateInput,
    CourseCreate,
    ForgotPasswordInput,
    PaginationQuery,
    ProjectFloat,
    ProjectRequestCreate,
    RefreshTokenInput,
    ResetPasswordInput,
    UserLoginInput,
    UserSignUpInput,
    VerifyPaymentInput,
)
from app.db.repositories import QueryOptions

router = APIRouter()
settings = get_settings()

# Cap for admin project-list uploads (5 MB); well above realistic sheets.
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _response(data=None, summary: str | None = None, **extra):
    payload = {"success": True}
    if summary is not None:
        payload["message"] = summary
    if data is not None:
        payload["data"] = data
    payload.update(extra)
    return payload


def _pagination(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    sort_by: str = Query(default="created_at", max_length=50, pattern="^[A-Za-z0-9_]+$"),
    sort_order: str = Query(default="desc", pattern="^(asc|desc)$"),
    search: str | None = Query(default=None, max_length=200),
    status_filter: str | None = Query(default=None, alias="status", max_length=50),
):
    return QueryOptions(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order, search=search, status=status_filter)


@router.get("/health")
def health_check():
    return {
        "success": True,
        "status": "ok",
        "version": settings.api_version,
        "date": date.today().isoformat(),
    }


@router.get("/live")
def liveness(services=Depends(get_services)):
    return _response(data=services.system.liveness(), summary="Liveness check passed")


@router.get("/ready")
def readiness(services=Depends(get_services)):
    result = services.system.readiness()
    return _response(data=result, summary="Readiness check passed")


@router.post("/auth/signup", status_code=status.HTTP_201_CREATED)
def user_signup(payload: UserSignUpInput, services=Depends(get_services)):
    result = services.auth.signup(payload)
    return _response(result, "Signup successful", **result)


@router.post("/auth/login")
def user_login(payload: UserLoginInput, services=Depends(get_services)):
    result = services.auth.login(payload)
    return _response(result, "Login successful", **result)


@router.post("/auth/refresh")
def refresh_tokens(payload: RefreshTokenInput, services=Depends(get_services)):
    result = services.auth.refresh_tokens(payload)
    return _response(result, "Token refreshed", **result)


@router.post("/auth/forgot-password")
def forgot_password(payload: ForgotPasswordInput, services=Depends(get_services)):
    result = services.auth.forgot_password(payload)
    return _response(result, result["message"], **result)


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordInput, services=Depends(get_services)):
    result = services.auth.reset_password(payload)
    return _response(result, result["message"], **result)


@router.get("/auth/oauth/login")
def oauth_login(portal: str = "customer", services=Depends(get_services)):
    result = services.auth.oauth_login(portal)
    return _response(data=result)


@router.get("/auth/callback")
async def oauth_callback(code: str, state: str = "customer", services=Depends(get_services)):
    return await services.auth.oauth_callback(code, state)


@router.get("/auth/session")
def get_session(current_user=Depends(get_current_user)):
    return _response(current_user, "Session active", **{"user": current_user})


@router.get("/auth/me")
def get_me(current_user=Depends(get_current_user)):
    return _response(current_user, "Current user fetched", **{"user": current_user})


@router.post("/auth/logout")
def logout(request: Request, services=Depends(get_services)):
    result = services.auth.logout(request)
    return _response(result, result["message"], **result)


@router.get("/courses")
def get_courses(options=Depends(_pagination), services=Depends(get_services)):
    items, meta = services.catalog.list_courses(options)
    return _response(data={"items": items, "pagination": meta})


@router.post("/courses", status_code=status.HTTP_201_CREATED)
def add_course(payload: CourseCreate, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.catalog.create_course(payload)
    return _response(result, result["message"], **result)


@router.delete("/courses/{course_id}")
def delete_course(course_id: str, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.catalog.delete_course(course_id)
    return _response(result, result["message"], **result)


@router.get("/projects")
def get_projects(options=Depends(_pagination), services=Depends(get_services)):
    items, meta = services.catalog.list_projects(options)
    return _response(data={"items": items, "pagination": meta})


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def float_project(payload: ProjectFloat, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.catalog.create_project(payload)
    return _response(result, result["message"], **result)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.catalog.delete_project(project_id)
    return _response(result, result["message"], **result)


@router.post("/projects/upload", status_code=status.HTTP_201_CREATED)
async def upload_projects(
    file: UploadFile = File(...),
    admin=Depends(get_admin_user),
    services=Depends(get_services),
):
    content = await file.read()
    if len(content) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="File too large (maximum 5 MB).")
    result = services.catalog.upload_projects(file.filename or "", content)
    return _response(result, result["message"], **result)


@router.post("/estimate")
def get_ml_estimate(payload: AdhocEstimateInput, current_user=Depends(get_current_user), services=Depends(get_services)):
    price = services.pricing.estimate(
        complexity=payload.complexity,
        num_features=payload.num_features,
        colors=payload.colors,
        num_pages=payload.num_pages,
        urgency=payload.urgency,
        color_type=payload.color_type,
    )
    return _response({"estimated_price": price}, "Estimate generated", estimated_price=price)


@router.get("/requests")
def get_requests(options=Depends(_pagination), current_user=Depends(get_current_user), services=Depends(get_services)):
    items, meta = services.requests.list_requests(current_user, options)
    return _response(data={"items": items, "pagination": meta})


@router.get("/requests/{request_id}")
def get_request_by_id(request_id: str, current_user=Depends(get_current_user), services=Depends(get_services)):
    result = services.requests.get_request_by_id(request_id, current_user)
    return _response(result, "Request fetched", **{"request": result})


@router.post("/requests", status_code=status.HTTP_201_CREATED)
def submit_project_request(payload: ProjectRequestCreate, background_tasks: BackgroundTasks, current_user=Depends(get_current_user), services=Depends(get_services)):
    result = services.requests.submit_project_request(payload, current_user, background_tasks)
    return _response(result, result["message"], **result)


@router.post("/requests/{request_id}/verify-payment")
def verify_payment(request_id: str, payload: VerifyPaymentInput, background_tasks: BackgroundTasks, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.requests.verify_payment(request_id, payload.price, admin, background_tasks)
    return _response(result, result["message"], **result)


@router.post("/requests/{request_id}/start")
def start_project_development(request_id: str, background_tasks: BackgroundTasks, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.requests.start_project_development(request_id, admin, background_tasks)
    return _response(result, result["message"], **result)


@router.post("/requests/{request_id}/deliver")
def deliver_project(request_id: str, background_tasks: BackgroundTasks, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.requests.deliver_project(request_id, admin, background_tasks)
    return _response(result, result["message"], **result)


@router.delete("/requests/{request_id}")
def delete_request(request_id: str, admin=Depends(get_admin_user), services=Depends(get_services)):
    result = services.requests.delete_request(request_id, admin)
    return _response(result, result["message"], **result)


@router.get("/notifications")
def get_notifications(recipient: str = "admin", options=Depends(_pagination), current_user=Depends(get_current_user), services=Depends(get_services)):
    if current_user.get("role") != "admin" and current_user.get("email") != recipient:
        from fastapi import HTTPException

        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access these notifications")

    items, meta = services.notifications.list_notifications(recipient, options.page, options.page_size, options.sort_by, options.sort_order)
    return _response(data={"items": items, "pagination": meta})


@router.post("/notifications/{notif_id}/read")
def read_notification(notif_id: str, current_user=Depends(get_current_user), services=Depends(get_services)):
    result = services.notifications.mark_read(notif_id, current_user)
    return _response(result, result["message"], **result)
