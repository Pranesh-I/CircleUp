"""Print a throwaway CA and a certificate for the sign-in stand-in, valid for two days, as JSON."""
import datetime as dt
import json

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

HOST = "cognito-idp.test-1.amazonaws.com"
now = dt.datetime.now(dt.timezone.utc)


def certificate(name, key, issuer, issuer_key, *extensions):
    builder = (x509.CertificateBuilder().subject_name(name).issuer_name(issuer).public_key(key.public_key())
               .serial_number(x509.random_serial_number())
               .not_valid_before(now - dt.timedelta(hours=1)).not_valid_after(now + dt.timedelta(days=2)))
    builder = builder.add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
    builder = builder.add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()), False)
    for extension, critical in extensions:
        builder = builder.add_extension(extension, critical)
    return builder.sign(issuer_key, hashes.SHA256()).public_bytes(serialization.Encoding.PEM).decode()


def subject(name):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])


ca_key, key = ec.generate_private_key(ec.SECP256R1()), ec.generate_private_key(ec.SECP256R1())
usage = dict.fromkeys(("digital_signature", "content_commitment", "key_encipherment", "data_encipherment",
                       "key_agreement", "encipher_only", "decipher_only"), False)
ca = certificate(subject("CircleUp e2e CA"), ca_key, subject("CircleUp e2e CA"), ca_key,
                 (x509.BasicConstraints(True, 0), True),
                 (x509.KeyUsage(**usage, key_cert_sign=True, crl_sign=True), True))
leaf = certificate(subject(HOST), key, subject("CircleUp e2e CA"), ca_key,
                   (x509.BasicConstraints(False, None), True),
                   (x509.SubjectAlternativeName([x509.DNSName(HOST)]), False),
                   (x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False))
print(json.dumps({"ca.crt": ca, "idp.crt": leaf, "idp.key": key.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()}))
