from __future__ import annotations

from fastapi import Depends, HTTPException, Request, status


def get_services(request: Request):
    return request.app.state.services


def get_current_user(request: Request):
    services = request.app.state.services
    return services.auth.get_current_user(request)


def get_admin_user(current_user=Depends(get_current_user)):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required")
    return current_user
