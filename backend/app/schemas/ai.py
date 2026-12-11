from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Language = Literal["sk", "ru", "uk", "en"]
Level = Literal["simple", "exam", "detailed"]


class StrictDTO(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Preferences(StrictDTO):
    language: Language = "sk"
    level: Level = "simple"


class ExplanationRequest(Preferences):
    document_id: UUID
    page_from: int = Field(ge=1, strict=True)
    page_to: int = Field(ge=1, strict=True)

    @model_validator(mode="after")
    def page_range(self):
        if not 0 <= self.page_to - self.page_from < 10:
            raise ValueError("Выберите от 1 до 10 последовательных страниц.")
        return self


class ChatCreate(StrictDTO):
    scope_type: Literal["all", "subject", "document"] = "all"
    scope_id: UUID | None = None
    title: str = Field(default="Новый диалог", min_length=1, max_length=200)
    explanation_id: UUID | None = None

    @model_validator(mode="after")
    def scope(self):
        if (self.scope_type == "all") != (self.scope_id is None):
            raise ValueError("Укажите существующий предмет или документ для выбранной области.")
        self.title = self.title.strip()
        if not self.title:
            raise ValueError("Название не может быть пустым.")
        return self


class MessageRequest(Preferences):
    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def nonempty(cls, value):
        if not value.strip():
            raise ValueError("Введите вопрос.")
        return value.strip()


class ModelCitation(StrictDTO):
    chunk_id: str = Field(min_length=1, max_length=100)
    quote: str = Field(default="", max_length=800)


class ModelAnswer(StrictDTO):
    answer: str = Field(min_length=1, max_length=18000)
    citations: list[ModelCitation] = Field(max_length=20)
    insufficient_evidence: bool


class ModelExplanation(StrictDTO):
    main_idea: str = Field(max_length=2000)
    plain_explanation: str = Field(max_length=6000)
    terms: list[str] = Field(max_length=20)
    analogy: str = Field(max_length=2000)
    examples: list[str] = Field(min_length=2, max_length=3)
    summary: str = Field(max_length=2000)
    questions: list[str] = Field(min_length=3, max_length=3)
    exam_formulation_sk: str = Field(default="", max_length=2500)
    citations: list[ModelCitation] = Field(max_length=20)
    insufficient_evidence: bool


class AISettingsUpdate(Preferences):
    chat_model: str = Field(min_length=1, max_length=120, pattern=r"^[\w.:-]+$")
    embed_model: str = Field(min_length=1, max_length=120, pattern=r"^[\w.:-]+$")
    confirm_reindex: bool = False

    @field_validator("chat_model", "embed_model")
    @classmethod
    def local_only(cls, value):
        if "cloud" in value.casefold():
            raise ValueError("Разрешены только локальные модели.")
        return value
