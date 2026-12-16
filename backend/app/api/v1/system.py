from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models.domain import Organization, User
from app.services.hindsight_service import HindsightService

router = APIRouter(prefix="/system", tags=["system"])


@router.get("/config")
def get_system_config(db: Session = Depends(get_db)):
    settings = get_settings()
    org = db.query(Organization).first()
    users = db.query(User).order_by(User.name.asc()).all()
    hindsight = HindsightService().check_health()
    return {
        "organization": {"id": org.id, "name": org.name} if org else None,
        "users": [
            {"id": u.id, "name": u.name, "email": u.email, "role": u.role}
            for u in users
        ],
        "llm": {
            "provider": settings.LLM_PROVIDER,
            "model": settings.LLM_MODEL,
            "fallback_model": settings.LLM_FALLBACK_MODEL,
            "configured": bool(settings.LLM_API_KEY) and not settings.LLM_API_KEY.startswith("replace_with_"),
        },
        "hindsight": hindsight,
    }
