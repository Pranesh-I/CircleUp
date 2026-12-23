"""Signed proof of the user a call acts for (CU-029, OPEN-21).

Identity checks the client's access token and signs a short-lived principal token
with its own workload key. The gateway and services pass the token on unchanged.
Every service checks it against the CircleUp CA it already trusts for mTLS, so
neither the gateway nor any other caller can name a user of its own choosing.

Format: ``v1.<certificate>.<claims>.<signature>``, each part base64url. The
certificate must carry the identity-svc URI SAN. The signature covers everything
before it, including the version, so it cannot be mistaken for a TLS signature.
"""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import json
import time
from collections.abc import Callable, Sequence

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa

from .context import Actor
from .errors import ConfigurationError, Unauthenticated
from .registry import spiffe_id
from .tls import TlsMaterial

ISSUER = "identity-svc"
#: Longer than any unary deadline, short enough that a leaked token is of little use.
LIFETIME_SECONDS = 60
#: Accepted clock difference between hosts.
LEEWAY_SECONDS = 5
#: Fits in gRPC's default metadata limit of 8 KiB together with everything else.
MAX_TOKEN_LENGTH = 6144

_VERSION = "v1"
_PSS = padding.PSS(padding.MGF1(hashes.SHA256()), padding.PSS.DIGEST_LENGTH)


def _encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _decode(text: str) -> bytes:
    return base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)


class PrincipalSigner:
    """Used by identity-svc only. Any other certificate is refused by the verifier."""

    def __init__(self, tls: TlsMaterial, *, clock: Callable[[], float] = time.time) -> None:
        try:
            key = serialization.load_pem_private_key(tls.private_key, None)
            certificate = x509.load_pem_x509_certificate(tls.certificate)
        except (ValueError, TypeError):
            raise ConfigurationError("the workload certificate or key cannot be used to sign principals") from None
        if not isinstance(key, (rsa.RSAPrivateKey, ec.EllipticCurvePrivateKey)):
            raise ConfigurationError("the workload key must be RSA or EC")
        self._key = key
        self._prefix = f"{_VERSION}.{_encode(certificate.public_bytes(serialization.Encoding.DER))}"
        self._clock = clock

    def sign(self, account_id: str, subject: str, verified_contacts: Sequence[str] = ()) -> str:
        if not subject:
            raise ValueError("a principal needs a subject")
        now = int(self._clock())
        claims = {"acc": account_id, "sub": subject, "con": list(verified_contacts), "iat": now, "exp": now + LIFETIME_SECONDS}
        signed = f"{self._prefix}.{_encode(json.dumps(claims, separators=(',', ':')).encode())}"
        if isinstance(self._key, rsa.RSAPrivateKey):
            signature = self._key.sign(signed.encode(), _PSS, hashes.SHA256())
        else:
            signature = self._key.sign(signed.encode(), ec.ECDSA(hashes.SHA256()))
        return f"{signed}.{_encode(signature)}"


class PrincipalVerifier:
    def __init__(self, ca_pem: bytes, *, clock: Callable[[], float] = time.time) -> None:
        try:
            self._authorities = x509.load_pem_x509_certificates(ca_pem)
        except ValueError:
            raise ConfigurationError("the CA certificate cannot be read") from None
        self._clock = clock
        #: Verified certificates. Only Identity's own certificate, before and after a renewal, gets in here.
        self._trusted: dict[str, x509.Certificate] = {}

    def verify(self, token: str) -> Actor:
        """Return the actor, or raise Unauthenticated without saying what was wrong."""
        try:
            return self._verify(token)
        except (ValueError, TypeError, KeyError, InvalidSignature, binascii.Error, x509.ExtensionNotFound,
                x509.DuplicateExtension):
            raise Unauthenticated("The principal is not valid") from None

    def _verify(self, token: str) -> Actor:
        if len(token) > MAX_TOKEN_LENGTH:
            raise ValueError("too long")
        signed, _, signature = token.rpartition(".")
        version, encoded_certificate, encoded_claims = signed.split(".")
        if version != _VERSION:
            raise ValueError("unknown version")
        now = self._clock()
        key = self._certificate(encoded_certificate, now).public_key()
        if isinstance(key, rsa.RSAPublicKey):
            key.verify(_decode(signature), signed.encode(), _PSS, hashes.SHA256())
        elif isinstance(key, ec.EllipticCurvePublicKey):
            key.verify(_decode(signature), signed.encode(), ec.ECDSA(hashes.SHA256()))
        else:
            raise ValueError("unsupported key")
        claims = json.loads(_decode(encoded_claims))
        issued, expires = int(claims["iat"]), int(claims["exp"])
        if not (issued - LEEWAY_SECONDS <= now < expires + LEEWAY_SECONDS and expires - issued <= LIFETIME_SECONDS):
            raise ValueError("expired or not valid yet")
        account_id, subject, contacts = claims["acc"], claims["sub"], claims["con"]
        if not isinstance(account_id, str) or not isinstance(subject, str) or not subject:
            raise ValueError("no subject")
        return Actor(account_id, subject, token=token, verified_contacts=tuple(str(c) for c in contacts))

    def _certificate(self, encoded: str, now: float) -> x509.Certificate:
        certificate = self._trusted.get(encoded)
        if certificate is None:
            certificate = x509.load_der_x509_certificate(_decode(encoded))
            self._check_issuer(certificate)
            if len(self._trusted) >= 8:
                self._trusted.clear()
            self._trusted[encoded] = certificate
        at = dt.datetime.fromtimestamp(now, dt.timezone.utc)
        if not certificate.not_valid_before_utc <= at <= certificate.not_valid_after_utc:
            raise ValueError("certificate expired")
        return certificate

    def _check_issuer(self, certificate: x509.Certificate) -> None:
        for authority in self._authorities:
            try:
                certificate.verify_directly_issued_by(authority)
                break
            except (ValueError, TypeError, InvalidSignature):
                continue
        else:
            raise ValueError("unknown authority")
        names = certificate.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        if names.get_values_for_type(x509.UniformResourceIdentifier) != [spiffe_id(ISSUER)]:
            raise ValueError("not signed by Identity")
        if certificate.extensions.get_extension_for_class(x509.BasicConstraints).value.ca:
            raise ValueError("a CA certificate cannot sign principals")


__all__ = ["LIFETIME_SECONDS", "PrincipalSigner", "PrincipalVerifier"]
