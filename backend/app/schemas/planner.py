from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    model_validator,
)

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10000)]
Semester = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
UTCInput = Annotated[AwareDatetime, AfterValidator(lambda value: value.astimezone(UTC))]
Priority = Literal["low", "medium", "high"]
TaskStatus = Literal["todo", "in_progress", "done"]


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class SubjectCreate(DTO):
    name: Name
    semester: Semester | None = None
    color: Color | None = None
    description: Description | None = None


class SubjectPatch(DTO):
    name: Name | None = None
    semester: Semester | None = None
    color: Color | None = None
    description: Description | None = None
    archived: StrictBool | None = None

    @model_validator(mode="after")
    def required_not_null(self):
        for key in ("name", "archived"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError(f"{key} cannot be null")
        return self


class SubjectRead(SubjectCreate):
    id: str
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime
    task_count: int = 0
    pending_tasks: int = 0


class TaskCreate(DTO):
    title: Name
    subject_id: UUID | None = None
    description: Description | None = None
    due_at: UTCInput | None = None
    priority: Priority = "medium"
    estimate_minutes: Annotated[int, Field(strict=True, ge=1, le=100000)] | None = None
    status: TaskStatus = "todo"


class TaskPatch(DTO):
    title: Name | None = None
    subject_id: UUID | None = None
    description: Description | None = None
    due_at: UTCInput | None = None
    priority: Priority | None = None
    estimate_minutes: Annotated[int, Field(strict=True, ge=1, le=100000)] | None = None
    status: TaskStatus | None = None

    @model_validator(mode="after")
    def required_not_null(self):
        for key in ("title", "priority", "status"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError(f"{key} cannot be null")
        return self


class TaskRead(DTO):
    id: str
    title: str
    subject_id: str | None
    subject_name: str | None = None
    subject_color: str | None = None
    description: str | None
    due_at: datetime | None
    estimate_minutes: int | None
    priority: Priority
    status: TaskStatus
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime
