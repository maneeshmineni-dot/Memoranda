from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.domain import MemoryEvent

try:
    from hindsight_client import Hindsight
except ImportError:  # pragma: no cover
    Hindsight = None


def _has_valid_hindsight_key(api_key: str) -> bool:
    return bool(api_key) and not api_key.startswith("replace_with_")


class HindsightService:
    def __init__(self) -> None:
        self.settings = get_settings()

    def _get_client(self):
        if Hindsight is None or not _has_valid_hindsight_key(self.settings.HINDSIGHT_API_KEY):
            return None
        return Hindsight(
            base_url=self.settings.HINDSIGHT_BASE_URL,
            api_key=self.settings.HINDSIGHT_API_KEY,
        )

    def check_health(self) -> dict[str, Any]:
        if not _has_valid_hindsight_key(self.settings.HINDSIGHT_API_KEY):
            return {
                "configured": False,
                "available": False,
                "bank_id": self.settings.HINDSIGHT_BANK_ID,
                "message": "HINDSIGHT_API_KEY is not configured.",
            }
        try:
            client = self._get_client()
            if client is None:
                return {"configured": False, "available": False, "bank_id": self.settings.HINDSIGHT_BANK_ID}
            return {
                "configured": True,
                "available": True,
                "bank_id": self.settings.HINDSIGHT_BANK_ID,
                "base_url": self.settings.HINDSIGHT_BASE_URL,
            }
        except Exception as exc:
            return {
                "configured": True,
                "available": False,
                "bank_id": self.settings.HINDSIGHT_BANK_ID,
                "message": str(exc),
            }

    def retain_event(
        self,
        db: Session,
        memory_event: MemoryEvent,
        content: str,
        context: str,
        timestamp: Optional[str] = None,
        tags: Optional[list[str]] = None,
    ) -> MemoryEvent:
        """Synchronize an already-committed MemoryEvent to Hindsight. Never rolls back DB on failure."""
        client = self._get_client()
        if client is None:
            memory_event.sync_status = "FAILED"
            memory_event.error_message = "Hindsight client unavailable or HINDSIGHT_API_KEY not configured."
            db.add(memory_event)
            db.commit()
            db.refresh(memory_event)
            return memory_event

        try:
            kwargs: dict[str, Any] = {
                "bank_id": self.settings.HINDSIGHT_BANK_ID,
                "content": content,
                "context": context,
                "document_id": memory_event.hindsight_document_id,
            }
            if timestamp:
                kwargs["timestamp"] = timestamp
            if tags:
                kwargs["tags"] = tags

            client.retain(**kwargs)
            memory_event.sync_status = "SYNCED"
            memory_event.error_message = None
            memory_event.synced_at = datetime.now(timezone.utc)
        except Exception as exc:
            memory_event.sync_status = "FAILED"
            memory_event.error_message = str(exc)[:500]

        db.add(memory_event)
        db.commit()
        db.refresh(memory_event)
        return memory_event

    def recall_vendor_history(
        self,
        vendor_name: str,
        query: str,
        category: Optional[str] = None,
    ) -> dict[str, Any]:
        client = self._get_client()
        if client is None:
            return {"available": False, "memories": [], "message": "Hindsight not configured."}

        try:
            full_query = f"Vendor: {vendor_name}. {query}" if vendor_name else query
            if category:
                full_query += f" Category: {category}."
            result = client.recall(
                bank_id=self.settings.HINDSIGHT_BANK_ID,
                query=full_query,
                budget="high",
                max_tokens=4000,
            )
            memories = _normalize_recall_result(result)
            return {"available": True, "memories": memories}
        except Exception as exc:
            return {"available": False, "memories": [], "message": str(exc)}

    def reflect_vendor_patterns(self, vendor_name: str, query: Optional[str] = None) -> dict[str, Any]:
        client = self._get_client()
        if client is None:
            return {
                "available": False,
                "text": "",
                "facts": [],
                "message": "Hindsight not configured.",
            }

        try:
            prompt_query = query or (
                f"Analyze recurring invoice discrepancies, tax mismatches, PO issues, and confirmed employee "
                f"resolutions for vendor {vendor_name}. Cite specific invoice numbers and dates."
            )
            result = client.reflect(
                bank_id=self.settings.HINDSIGHT_BANK_ID,
                query=prompt_query,
                budget="high",
                include_facts=True,
                max_tokens=4000,
            )
            text = getattr(result, "text", None) or (result.get("text") if isinstance(result, dict) else str(result))
            raw_facts = getattr(result, "based_on", None) or getattr(result, "facts", None) or (
                result.get("based_on") or result.get("facts") if isinstance(result, dict) else []
            )
            facts = _normalize_recall_result(raw_facts)
            return {"available": True, "text": text or "", "facts": facts}
        except Exception as exc:
            return {"available": False, "text": "", "facts": [], "message": str(exc)}


def _normalize_recall_result(result: Any) -> list[dict[str, Any]]:
    if result is None:
        return []
    items = getattr(result, "results", None)
    if items is None:
        items = result if isinstance(result, list) else (result.get("results", []) if isinstance(result, dict) else [])

    normalized: list[dict[str, Any]] = []
    for item in items:
        if isinstance(item, dict):
            normalized.append(
                {
                    "id": item.get("id") or item.get("document_id"),
                    "content": item.get("text") or item.get("content") or "",
                    "context": item.get("context") or "",
                    "timestamp": item.get("occurred_start") or item.get("timestamp") or "",
                    "type": item.get("type") or "experience",
                    "tags": item.get("tags") or [],
                }
            )
        else:
            normalized.append(
                {
                    "id": getattr(item, "id", None) or getattr(item, "document_id", None),
                    "content": getattr(item, "text", None) or getattr(item, "content", None) or str(item),
                    "context": getattr(item, "context", "") or "",
                    "timestamp": getattr(item, "occurred_start", None) or getattr(item, "timestamp", "") or "",
                    "type": getattr(item, "type", "experience") or "experience",
                    "tags": getattr(item, "tags", []) or [],
                }
            )
    return normalized
