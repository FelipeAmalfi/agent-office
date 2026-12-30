"""Composition root for the independent FastAPI app."""

from collections.abc import Mapping

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi

from app.api.health import router as health_router
from app.config import Settings
from app.contexts.runs.api.runs import router as runs_router
from app.contexts.spaces.api.spaces import router as spaces_router
from app.shared.http.protected_space_cache import NoSpaceCache
from app.space_composition import load_run_snapshot_service, load_space_services


def create_app(
    settings: Settings | None = None, *, source: Mapping[str, str] | None = None
) -> FastAPI:
    config = settings if settings is not None else Settings.from_environment(source)
    app = FastAPI(
        title="Agent Office API",
        version="0.3.0",
        debug=False,
        redirect_slashes=False,
        docs_url="/docs" if config.expose_docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if config.expose_docs else None,
    )
    if config.allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(config.allowed_origins),
            allow_credentials=False,
            allow_methods=["GET"],
            allow_headers=["Authorization"],
            expose_headers=["WWW-Authenticate"],
        )
    app.add_middleware(NoSpaceCache)
    app.state.space_services = load_space_services(source)
    app.state.run_snapshot_service = load_run_snapshot_service(app.state.space_services, source)
    app.include_router(health_router)
    app.include_router(spaces_router)
    app.include_router(runs_router)

    def openapi() -> dict:
        if app.openapi_schema is None:
            schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
            schema.setdefault("components", {}).setdefault("securitySchemes", {})["bearerAuth"] = {
                "type": "http",
                "scheme": "bearer",
                "description": "Verified JWT access bearer token; browser session UX pending.",
            }
            app.openapi_schema = schema
        return app.openapi_schema

    app.openapi = openapi
    return app
