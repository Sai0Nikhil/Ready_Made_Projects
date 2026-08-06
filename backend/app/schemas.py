from __future__ import annotations

import re
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.security import validate_password_strength


EMAIL_PATTERN = r"^[^\s@]+@[^\s@]+\.[^\s@]+$"
SLUG_PATTERN = r"^[A-Za-z0-9_-]+$"
CONTROL_CHAR_PATTERN = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(value: str | None) -> str | None:
    if value is None:
        return value
    return CONTROL_CHAR_PATTERN.sub("", value).strip()


class PaginationQuery(BaseModel):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)
    sort_by: str = Field(default="created_at")
    sort_order: Literal["asc", "desc"] = "desc"
    search: Optional[str] = Field(default=None, max_length=200)
    status: Optional[str] = Field(default=None, max_length=50)


class CourseCreate(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=5, max_length=2000)
    duration: str = Field(default="8 weeks", max_length=50)
    tags: list[str] = Field(default_factory=list)

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, value: list[str]) -> list[str]:
        return [cleaned for tag in value if tag and (cleaned := clean_text(tag))]

    @field_validator("title", "description", "duration")
    @classmethod
    def validate_text_fields(cls, value: str) -> str:
        return clean_text(value) or ""


class ProjectFloat(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=5, max_length=2000)
    category: str = Field(min_length=2, max_length=120)
    base_complexity: Literal["low", "medium", "high"] = "medium"

    @field_validator("title", "description", "category")
    @classmethod
    def validate_text_fields(cls, value: str) -> str:
        return clean_text(value) or ""


class SpecsInput(BaseModel):
    colors: str = Field(min_length=1, max_length=500)
    color_type: Literal["standard", "custom", "premium"] = "standard"
    features: list[str] = Field(default_factory=list)
    num_features: int = Field(default=3, ge=0, le=100)
    num_pages: int = Field(default=5, ge=1, le=1000)
    urgency: Literal["standard", "urgent"] = "standard"
    custom_requirements: str = Field(default="", max_length=4000)

    @field_validator("features")
    @classmethod
    def validate_features(cls, value: list[str]) -> list[str]:
        return [cleaned for item in value if item and (cleaned := clean_text(item))]

    @field_validator("colors", "custom_requirements")
    @classmethod
    def validate_text_fields(cls, value: str) -> str:
        return clean_text(value) or ""


class ProjectRequestCreate(BaseModel):
    project_id: Optional[str] = Field(default=None, max_length=100)
    project_title: str = Field(min_length=2, max_length=200)
    customer_name: str = Field(min_length=2, max_length=120)
    customer_email: str = Field(min_length=5, max_length=254, pattern=EMAIL_PATTERN)
    specs: SpecsInput

    @field_validator("project_id", "project_title", "customer_name", "customer_email")
    @classmethod
    def validate_text_fields(cls, value: str | None) -> str | None:
        return clean_text(value)

    @field_validator("customer_email")
    @classmethod
    def normalize_customer_email(cls, value: str) -> str:
        return value.lower()


class PriceEstimateInput(BaseModel):
    price: float = Field(ge=0, le=100_000_000, allow_inf_nan=False)


class RespondOfferInput(BaseModel):
    action: Literal["accept", "reject", "negotiate"]
    counter_price: Optional[float] = Field(default=0.0, ge=0, le=100_000_000, allow_inf_nan=False)
    message: Optional[str] = Field(default="", max_length=2000)

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str | None) -> str:
        return clean_text(value) or ""


class AdhocEstimateInput(BaseModel):
    complexity: Literal["low", "medium", "high"]
    num_features: int = Field(ge=0, le=100)
    colors: str = Field(min_length=1, max_length=500)
    num_pages: int = Field(ge=1, le=1000)
    urgency: Literal["standard", "urgent"]
    color_type: Literal["standard", "custom", "premium"] = "standard"

    @field_validator("colors")
    @classmethod
    def validate_colors(cls, value: str) -> str:
        return clean_text(value) or ""


class UserSignUpInput(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default="", max_length=120)

    @field_validator("email")
    @classmethod
    def normalize_email_field(cls, value: str) -> str:
        return (clean_text(value) or "").lower()

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str:
        return clean_text(value) or ""

    @model_validator(mode="after")
    def enforce_password_policy(self):
        validate_password_strength(self.password, self.email)
        return self


class UserLoginInput(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email_field(cls, value: str) -> str:
        return (clean_text(value) or "").lower()


class ForgotPasswordInput(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=EMAIL_PATTERN)

    @field_validator("email")
    @classmethod
    def normalize_email_field(cls, value: str) -> str:
        return (clean_text(value) or "").lower()


class ResetPasswordInput(BaseModel):
    email: str = Field(min_length=5, max_length=254, pattern=EMAIL_PATTERN)
    code: str = Field(min_length=4, max_length=12)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email_field(cls, value: str) -> str:
        return (clean_text(value) or "").lower()

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        return clean_text(value) or ""

    @model_validator(mode="after")
    def enforce_password_policy(self):
        validate_password_strength(self.new_password, self.email)
        return self


class RefreshTokenInput(BaseModel):
    refresh_token: str = Field(min_length=20, max_length=4096)


class ApiEnvelope(BaseModel):
    success: bool = True
    message: Optional[str] = None
    data: object | None = None
    meta: dict[str, object] = Field(default_factory=dict)


class PaginationMeta(BaseModel):
    page: int
    page_size: int
    total_items: int
    total_pages: int
    sort_by: str
    sort_order: str


class ListEnvelope(BaseModel):
    success: bool = True
    data: list[object] = Field(default_factory=list)
    meta: PaginationMeta
