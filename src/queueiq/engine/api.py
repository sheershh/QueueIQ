"""HTTP API over the lean engine, for serverless hosting (decisions D-063).

Same answers and input errors as api/main.py (which serves the full service), under /api/v1:

    GET  /api/v1/health                       model, training rows, build (never cached)
    GET  /api/v1/options | context | crowding  fixed for a given model build
    GET  /api/v1/predict | explain | percentiles | comparable
             ?iso=PJM&state=VA&fuel=solar&capacity_mw=150[&county=51041][&storage=true]
    POST /api/v1/predict[?explain=true], POST /api/v1/compare   bodies as in api/main.py

A successful GET depends only on its URL and the model build, so it is marked cacheable and the
CDN answers repeats without running any code. Vercel empties its CDN cache on every new
deployment, so a cached answer never outlives the model that produced it.
"""

import time
import uuid
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from queueiq.engine.core import Engine
from queueiq.service.schema import CompareRequest, InputError, ProjectInput

PREFIX = "/api/v1"
# Browsers keep an answer for an hour; the CDN keeps it until the next deployment purges it.
CACHE = "public, max-age=3600, s-maxage=31536000, stale-while-revalidate=86400"
Project = Annotated[ProjectInput, Query()]


def create_app(folder: Path) -> FastAPI:
    folder = Path(folder)
    started = time.perf_counter()
    engine = Engine(folder)
    load_seconds = round(time.perf_counter() - started, 3)
    instance = uuid.uuid4().hex[:8]  # tells apart the copies a host runs (load tests count them)
    build_file = folder / "BUILD"
    build = build_file.read_text().strip() if build_file.exists() else "local"

    app = FastAPI(
        title="QueueIQ",
        description="Competing-risks predictions for US interconnection-queue projects "
        "(lean numpy engine; same model and answers as the full service).",
        version="1.0.0",
        docs_url=f"{PREFIX}/docs",
        openapi_url=f"{PREFIX}/openapi.json",
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST"], allow_headers=["*"]
    )

    @app.middleware("http")
    async def timing(request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["Server-Timing"] = f"app;dur={1000 * (time.perf_counter() - start):.1f}"
        response.headers["X-QueueIQ-Instance"] = instance
        return response

    @app.exception_handler(InputError)
    async def input_error(_: Request, exc: InputError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": exc.problems})

    def cached(data) -> JSONResponse:
        return JSONResponse(data, headers={"Cache-Control": CACHE})

    @app.get("/", include_in_schema=False)
    def root():
        return {"name": "QueueIQ API", "docs": f"{PREFIX}/docs", "health": f"{PREFIX}/health"}

    @app.get(f"{PREFIX}/health")
    def health():
        body = {**engine.health(), "engine": "numpy", "build": build, "load_seconds": load_seconds}
        return JSONResponse(body, headers={"Cache-Control": "no-store"})

    @app.get(f"{PREFIX}/options")
    def options():
        return cached(engine.options())

    @app.get(f"{PREFIX}/context")
    def context():
        return cached(engine.context())

    @app.get(f"{PREFIX}/crowding")
    def crowding():
        return cached(engine.crowding())

    @app.get(f"{PREFIX}/predict")
    def predict(project: Project):
        return cached(engine.predict(project.model_dump()))

    @app.get(f"{PREFIX}/explain")
    def explain(project: Project):
        return cached(engine.explain(project.model_dump()))

    @app.get(f"{PREFIX}/percentiles")
    def percentiles(project: Project):
        return cached(engine.percentiles(project.model_dump()))

    @app.get(f"{PREFIX}/comparable")
    def comparable(project: Project):
        return cached(engine.comparable(project.model_dump()))

    @app.post(f"{PREFIX}/predict")
    def predict_post(project: ProjectInput, explain: bool = Query(False)):
        p = project.model_dump()
        out = engine.predict(p)
        if explain:
            out["explanation"] = engine.explain(p)
        return out

    @app.post(f"{PREFIX}/compare")
    def compare(req: CompareRequest):
        return {"projects": engine.compare([p.model_dump() for p in req.projects])}

    return app


def local_app() -> FastAPI:
    """The API over build/engine/ for local development (`make engine-api`)."""
    from queueiq.engine import OUT_DIR

    return create_app(OUT_DIR)
