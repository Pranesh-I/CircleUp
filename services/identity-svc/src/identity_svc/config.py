"""Identity's own settings. The values are not secret."""
from __future__ import annotations

import datetime as dt
import os
import re
from collections.abc import Mapping
from dataclasses import dataclass

from circleup_grpc import ConfigurationError

_ISSUER = re.compile(r"https://cognito-idp\.[a-z0-9-]+\.amazonaws\.com/[A-Za-z0-9_-]+")
_CLIENT_ID = re.compile(r"[A-Za-z0-9_+]{1,128}")


@dataclass(frozen=True)
class IdentitySettings:
    #: Empty means that no sign-in is accepted.
    issuer: str = ""
    #: App clients whose access tokens are accepted.
    client_ids: frozenset[str] = frozenset()
    #: Not decided yet (docs/contract-coverage.md); a default that can be changed.
    invitation_lifetime: dt.timedelta = dt.timedelta(days=7)
    code_lifetime: dt.timedelta = dt.timedelta(minutes=10)

    def __post_init__(self) -> None:
        if self.issuer and not _ISSUER.fullmatch(self.issuer):
            raise ConfigurationError("COGNITO_ISSUER must be a Cognito user pool issuer URL")
        if bad := [c for c in self.client_ids if not _CLIENT_ID.fullmatch(c)]:
            raise ConfigurationError(f"invalid Cognito client ID: {bad[0]}")
        if self.issuer and not self.client_ids:
            raise ConfigurationError("COGNITO_ISSUER needs COGNITO_MOBILE_CLIENT_ID or COGNITO_WEB_CLIENT_ID")
        if self.invitation_lifetime <= dt.timedelta(0) or self.code_lifetime <= dt.timedelta(0):
            raise ConfigurationError("lifetimes must be positive")

    @classmethod
    def from_env(cls, environ: Mapping[str, str] | None = None) -> IdentitySettings:
        env = os.environ if environ is None else environ
        clients = (env.get(k, "").strip() for k in ("COGNITO_MOBILE_CLIENT_ID", "COGNITO_WEB_CLIENT_ID"))
        try:
            days = int(env.get("CIRCLEUP_ORGANIZATION_INVITATION_DAYS") or 7)
            minutes = int(env.get("CIRCLEUP_CONTACT_CODE_MINUTES") or 10)
        except ValueError:
            raise ConfigurationError("lifetimes must be whole numbers") from None
        return cls(env.get("COGNITO_ISSUER", "").strip().rstrip("/"), frozenset(c for c in clients if c),
                   dt.timedelta(days=days), dt.timedelta(minutes=minutes))
