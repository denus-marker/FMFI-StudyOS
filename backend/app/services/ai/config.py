from sqlalchemy.orm import Session

from app.models import Setting


def ai_settings(app):
    with Session(app.state.engine) as db:
        stored = db.get(Setting, "ai")
        changes = {
            key: value
            for key, value in (stored.value_json if stored else {}).items()
            if key in ("chat_model", "embed_model")
        }
    return app.state.settings.model_copy(update=changes)


def preferences(app):
    config = ai_settings(app)
    with Session(app.state.engine) as db:
        stored = db.get(Setting, "ai")
        values = stored.value_json if stored else {}
    return {
        "chat_model": config.chat_model,
        "embed_model": config.embed_model,
        "language": values.get("language", config.default_study_language),
        "level": values.get("level", "simple"),
    }


def provider(app, config=None):
    return app.state.ai_provider_factory(config or ai_settings(app))
