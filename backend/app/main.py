from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import dashboard, exceptions, invoices, memory, sales_rag, system, vendors
from app.core.config import get_settings
from app.core.database import Base, engine
from app.services.hindsight_service import HindsightService

settings = get_settings()

# Ensure all tables exist on startup
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="Memora AP — Intelligent Accounts Payable Agent",
    version="1.0.0",
    description="Accounts Payable ledger, deterministic validation, and Hindsight contextual memory API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.FRONTEND_URL,
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
@app.get("/api/v1/health")
def health_check():
    return {
        "status": "ok",
        "environment": settings.APP_ENV,
        "hindsight": HindsightService().check_health(),
    }


app.include_router(invoices.router, prefix="/api/v1")
app.include_router(vendors.router, prefix="/api/v1")
app.include_router(exceptions.router, prefix="/api/v1")
app.include_router(memory.router, prefix="/api/v1")
app.include_router(dashboard.router, prefix="/api/v1")
app.include_router(system.router, prefix="/api/v1")
app.include_router(sales_rag.router, prefix="/api/v1")
