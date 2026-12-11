from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, StrictBool
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import Setting

router = APIRouter()
DB = Annotated[Session, Depends(get_db)]


@router.get("/health")
def health(request: Request, db: DB):
    db.execute(text("SELECT 1"))
    return {
        "status": "ok",
        "database": "ok",
        "version": "1.0.0",
        "data_dir": str(request.app.state.settings.resolved_data_dir),
        "timezone": "Europe/Bratislava",
        "offline_mode": True,
    }


class SetupUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    onboarding_completed: StrictBool


@router.get("/settings")
def settings(db: DB):
    value = db.get(Setting, "onboarding")
    return {"onboarding_completed": value.value_json["completed"] if value else False}


@router.patch("/settings")
def update_settings(body: SetupUpdate, db: DB):
    value = db.get(Setting, "onboarding")
    if value is None:
        value = Setting(key="onboarding", value_json={"completed": body.onboarding_completed})
        db.add(value)
    else:
        value.value_json = {"completed": body.onboarding_completed}
    db.commit()
    return settings(db)
