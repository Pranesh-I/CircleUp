"""Identity routes that cannot be generated.

Ordinary REST routes come from proto/circleup/identity/v1/identity.proto; do not add them
here. Call ``circleup_gateway.auth.authenticate`` first unless the route verifies
its own signature, then use ``app.state.backends``.
"""
from __future__ import annotations

from fastapi import APIRouter

router = APIRouter()
