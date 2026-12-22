# AWS development configuration and evidence (CU-009)

Status: repository-side configuration and documentation for resources already
created manually by Pranesh. The CU-009 tracker entry is "Confirm AWS/Cognito and
private S3 development access". The provider results below were reported by the
repository owner on 22 December 2026; this documentation task did not execute
AWS integration tests or create, modify or delete AWS resources. No raw AWS test
logs, object key/version, authorization code, signed URL or token were supplied.

Follow [ADR-002/008 and the identity/storage commitments](adr/README.md),
[V1 eligibility rules](requirements/business-rules-v1.md) and the
[development workflow](development-workflow.md). Local Compose remains the
development baseline; these resources do not authorize further provisioning or
establish staging/production readiness. OPEN-13/OPEN-14 and full T-01 through
T-11 acceptance retain their existing status.

## Existing resources and configuration

| Resource | Development value | Notes |
| --- | --- | --- |
| AWS Region | `ap-south-1` | Use consistently for CLI/SDK requests |
| IAM developer | `circleup-dev` | Human development identity, not an application identity |
| IAM group | `circleup-developers` | Exact policy documents/effective permissions not supplied |
| Local CLI profile | `circleup-bootstrap` | Existing source profile for MFA session creation |
| Private S3 bucket | `circleup-dev-media-187157282802` | Private media storage; no public object/website path |
| Cognito user pool | `circleup-dev-users` | Essentials feature plan |
| User pool ID | `ap-south-1_vpSKW3G8p` | Existing development pool |
| Mobile app client | `circleup-dev-mobile` | Mobile integration remains pending |
| Mobile client ID | `7js93n4rrtsr5m1j7j76fa7ua0` | Identifier, not a client secret or token |
| Expected issuer | `https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_vpSKW3G8p` | Derived OIDC issuer; not the managed-login hostname |

These identifiers are non-secret configuration and are recorded in
[.env.example](../.env.example). Copy it to an ignored `.env` only if missing;
preserve existing local configuration. Do not add AWS access keys, passwords,
session tokens, authorization codes, refresh/access/ID tokens or presigned URLs
to either file. There is no application dotenv/SDK integration implemented yet:
the example defines names for future consumers; it does not load settings into
PowerShell, containers or an application automatically.

`AWS_REGION` and `AWS_PROFILE` are standard AWS settings. `S3_MEDIA_BUCKET`,
`COGNITO_USER_POOL_ID`, `COGNITO_MOBILE_CLIENT_ID` and `COGNITO_ISSUER` are
CircleUp configuration names for future consumers. Keep Cognito IDs out of
generic AWS credential fields. No Cognito identity pool, web/admin app-client
IDs, managed-login domain, callback URI, KMS key or production role ARN has been
invented. A mobile public client must not embed a client secret; that client's
actual secret/OAuth/callback configuration still needs inspection and PKCE tests.

## Reported provider validation evidence

"Reported PASS" means the owner supplied a successful outcome, not that this
task independently re-executed or captured the test. Retain only sanitized
status, test date, resource IDs and checksum comparison results as evidence.

| Area | Reported configuration/result | Evidence status |
| --- | --- | --- |
| AWS CLI | AWS CLI 2.44.5 working on Windows 11, reported 22 December 2026 | Reported PASS |
| AWS access | MFA temporary session creation succeeded, reported 22 December 2026 | Reported PASS |
| STS identity | STS confirmed the circleup-dev IAM identity, reported 22 December 2026 | Reported PASS |
| S3 protection | Private bucket; HTTPS-only bucket policy | Reported PASS |
| S3 access | Upload and download succeeded | Reported PASS |
| S3 current-object listing | ListObjectsV2 succeeded with no Contents field; no current objects were listed, reported 22 December 2026 | Reported PASS for the listing; explicit object count pending owner evidence |
| S3 current object count | Explicit count not yet supplied by the owner | PENDING owner evidence |
| S3 bucket versioning | Versioning status not yet supplied by the owner | PENDING owner evidence |
| Anonymous S3 access | Object access rejected | Reported PASS |
| Presigned download | HTTP 200; SHA-256 matched the uploaded file | Reported PASS; no URL/checksum value retained |
| Cognito registration | Invitation-only; public SignUp rejected with NotAuthorizedException | Reported PASS |
| Password policy | Minimum length 12 | Reported verified |
| Cognito MFA | Optional TOTP configuration | Reported verified; enrollment/challenge not tested |
| Recovery | Email-only account recovery | Reported verified; recovery flow not tested |
| Client protections | Token revocation and user enumeration protection enabled | Reported verified; application handling not tested |
| Token validity | Access 60 minutes; refresh 5 days | Reported verified; JWT exchange/validation pending |
| Admin invitation | Test user received an invitation email | Reported PASS |
| Managed login | Temporary password changed; managed login succeeded; status Confirmed | Reported PASS |
| Temporary S3 object cleanup | Empty current-object listing reported; exact key/version and historical version/delete-marker evidence unavailable | Historical cleanup UNVERIFIED |

Private access and HTTPS-only enforcement are recorded as reported. Exact bucket
policy JSON, all Block Public Access flags, object ownership, encryption settings,
versioning, CORS, IAM MFA conditions and effective least-privilege policies were
not captured here; do not claim those detailed settings were independently audited.
Account confirmation and invitation delivery do not establish email ownership
verification (`email_verified` evidence/verification flow remains pending).

IAM MFA and Cognito end-user TOTP are separate systems. A successful developer
STS session does not prove Cognito MFA enrollment or challenges. Similarly,
token revocation being enabled does not prove application session invalidation
or the baseline's active-access revocation bound.

## Local development and repository validation

Use the [CU-008 guide](infrastructure-bootstrap.md) for private local databases,
cache and broker. These services do not need AWS keys. Do not mount the host
`.aws` directory or inject developer credentials into their containers.

From the repository root:

```bash
# Validate configuration without starting/recreating containers.
docker compose -f infra/compose/compose.yaml config --quiet
bash -n scripts/ci/smoke.sh
bash scripts/ci/smoke.sh
git diff --check
git diff --cached --check
```

Review `.env.example` against the resource table, verify the pool/issuer region
match and check that no credential value is present. No live AWS call is needed
for these repository checks. Do not interpret a local smoke pass as S3/Cognito
application integration, mobile authentication, or remote CI evidence.

## PowerShell MFA session and automatic cleanup

Use AWS CLI v2 in a dedicated PowerShell session. The existing
`circleup-bootstrap` source profile must already resolve to the IAM user's
long-term bootstrap credentials, secured outside this repository. STS
GetSessionToken cannot be renewed using another GetSessionToken session.
Do not use root credentials, put keys in commands, change persistent environment
variables with `setx`, or write returned session credentials back to a profile.

The following is a documented procedure, not a command executed in this task.
Copy the actual existing MFA device ARN from IAM; do not guess it from the user
name. Keep transcripts, CLI `--debug` and shell tracing off. MFA codes are prompted
instead of pasted into command history; the CLI briefly receives the code as an
argument, so do not run it on an untrusted/shared workstation.

```powershell
# Clear stale process credentials before selecting the existing source profile.
$sessionEnvNames = @(
    'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN', 'AWS_SECURITY_TOKEN'
)
foreach ($name in $sessionEnvNames) {
    Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
}
$env:AWS_REGION = 'ap-south-1'
$env:AWS_PROFILE = 'circleup-bootstrap'
$env:AWS_PAGER = ''
$mfaCodeSecure = $null
$mfaCode = $null
$stsJson = $null
$session = $null

try {
    $mfaArn = Read-Host 'Existing IAM MFA device ARN'
    $mfaCodeSecure = Read-Host 'Current MFA code' -AsSecureString
    $mfaCode = [System.Net.NetworkCredential]::new('', $mfaCodeSecure).Password

    # Capture JSON in memory: do not echo it, use Tee-Object or save it to disk.
    $stsJson = & aws sts get-session-token `
        --profile circleup-bootstrap --region ap-south-1 `
        --serial-number $mfaArn --token-code $mfaCode `
        --duration-seconds 3600 --output json --no-cli-pager
    if ($LASTEXITCODE -ne 0) { throw 'MFA session creation failed.' }
    $session = ($stsJson | ConvertFrom-Json -ErrorAction Stop).Credentials
    if (!$session.AccessKeyId -or !$session.SecretAccessKey -or !$session.SessionToken) {
        throw 'STS did not return complete session credentials.'
    }
    $env:AWS_ACCESS_KEY_ID = $session.AccessKeyId
    $env:AWS_SECRET_ACCESS_KEY = $session.SecretAccessKey
    $env:AWS_SESSION_TOKEN = $session.SessionToken
    Write-Host "Temporary session expires: $($session.Expiration)"

    # Omit --profile here so the temporary environment credentials are used.
    # Review only the account/ARN; this output contains no credential values.
    & aws sts get-caller-identity --region ap-south-1 `
        --query '{Account:Account,Arn:Arn}' --output json --no-cli-pager
    if ($LASTEXITCODE -ne 0) { throw 'Temporary-session identity check failed.' }

    # Place separately authorized read-only checks from the next section here,
    # while the MFA credentials are active, before finally clears them.
}
finally {
    foreach ($name in $sessionEnvNames) {
        Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    }
    Remove-Item Env:AWS_PROFILE -ErrorAction SilentlyContinue
    Remove-Item Env:AWS_REGION -ErrorAction SilentlyContinue
    Remove-Item Env:AWS_PAGER -ErrorAction SilentlyContinue
    if ($null -ne $mfaCodeSecure) { $mfaCodeSecure.Dispose() }
    Remove-Variable mfaCode, mfaCodeSecure, stsJson, session, mfaArn `
        -ErrorAction SilentlyContinue
}
```

Environment credentials are process-scoped; child processes inherit them. Avoid
launching persistent applications while the session is active. `finally` clears
this process's session environment on success or error, but cannot revoke already
issued STS credentials or erase copies inherited by children. Close those child
processes and the dedicated shell after use; plaintext .NET strings are not a
guaranteed zeroization mechanism. The source profile is intentionally unchanged.
After cleanup AWS CLI may fall back to other stored profiles, so failure of one
subsequent command is not a reliable "all credentials removed" test. Check only
the presence/absence of the four process variables, never display their values.

## AWS integration checks for a future authorized session

These examples are read-only. They were not executed here. Place them inside
the preceding `try` block after the identity check. Do not add `--profile` while
using the MFA environment session. On any nonzero CLI exit code, stop and record
the sanitized error; an authorization error is not a passing test.

```powershell
# Read bucket protection, location and policy without creating objects.
aws s3api get-bucket-location --bucket circleup-dev-media-187157282802 --region ap-south-1
if ($LASTEXITCODE -ne 0) { throw 'S3 location read failed.' }
aws s3api get-public-access-block --bucket circleup-dev-media-187157282802 --region ap-south-1
if ($LASTEXITCODE -ne 0) { throw 'S3 public-access-block read failed.' }
aws s3api get-bucket-policy-status --bucket circleup-dev-media-187157282802 --region ap-south-1
if ($LASTEXITCODE -ne 0) { throw 'S3 policy-status read failed.' }
aws s3api get-bucket-policy --bucket circleup-dev-media-187157282802 --region ap-south-1
if ($LASTEXITCODE -ne 0) { throw 'S3 policy read failed.' }

# Inspect selected non-secret pool/client fields, never dump the full client.
aws cognito-idp describe-user-pool --user-pool-id ap-south-1_vpSKW3G8p --region ap-south-1 --query 'UserPool.{Name:Name,Tier:UserPoolTier,InviteOnly:AdminCreateUserConfig.AllowAdminCreateUserOnly,MinimumPasswordLength:Policies.PasswordPolicy.MinimumLength,Mfa:MfaConfiguration,Recovery:AccountRecoverySetting.RecoveryMechanisms}'
if ($LASTEXITCODE -ne 0) { throw 'Cognito pool read failed.' }
aws cognito-idp get-user-pool-mfa-config --user-pool-id ap-south-1_vpSKW3G8p --region ap-south-1 --query '{Mfa:MfaConfiguration,SoftwareToken:SoftwareTokenMfaConfiguration.Enabled}'
if ($LASTEXITCODE -ne 0) { throw 'Cognito MFA configuration read failed.' }
aws cognito-idp describe-user-pool-client --user-pool-id ap-south-1_vpSKW3G8p --client-id 7js93n4rrtsr5m1j7j76fa7ua0 --region ap-south-1 --query 'UserPoolClient.{Name:ClientName,Access:AccessTokenValidity,Refresh:RefreshTokenValidity,Units:TokenValidityUnits,Revocation:EnableTokenRevocation,Enumeration:PreventUserExistenceErrors,OAuthFlows:AllowedOAuthFlows,Callbacks:CallbackURLs}'
if ($LASTEXITCODE -ne 0) { throw 'Cognito app-client read failed.' }
```

Check token validity together with `TokenValidityUnits`; raw numbers alone may
represent hours rather than minutes/days. Inspect the HTTPS-only bucket policy's
explicit denial of non-TLS access, not only policy-public status. Block Public
Access and bucket-policy status are complementary evidence, not substitutes for
anonymous-object testing. User-pool/client metadata can be reviewed without
retrieving passwords, client-secret values or user tokens.

To repeat the already reported S3 upload/download test, obtain separate permission
for the object write and later deletion first. Use a unique recorded test key,
non-personal test bytes, SHA-256 comparison and a presigned download valid for
at most 60 seconds under V1's download rules, kept only in process memory.
Capture HTTP status and equality, not the URL. Verify
anonymous rejection while the object is known to exist. Finish with explicitly
authorized cleanup and record key/version-scoped absence evidence. Do not make
the bucket public or relax policy/CORS/IAM permissions to get a test to pass.
No write/delete command or such test was run in this repository-side task.

## Temporary S3 object cleanup: unverified

On 22 December 2026 the owner reported that authenticated S3 ListObjectsV2
succeeded with no Contents field, indicating that no current objects were listed.
This records the listing outcome without inventing an explicit count or bucket
versioning status. Both remain pending until the owner supplies them.

The listing does not establish removal of historical object versions or delete
markers. No exact validation object key, version ID, deletion result or historical
cleanup evidence was supplied or found in repository evidence. Historical cleanup
remains **UNVERIFIED**, not "done". Do not guess the key, delete arbitrary prefixes
or use an expired signed URL/anonymous denial as proof of object deletion.

When the exact key is available, an authorized developer can perform a read-only
`aws s3api head-object` for that bucket/key during the MFA session. A successful
response means the current object still exists. A 403 is inconclusive; a missing
object can return 403 when ListBucket permission is absent. A 404 only supports
absence of the requested current object/version when permission/context are
known; it does not prove historical versions were purged. If versioning is enabled,
review the exact key's versions/delete markers with authorized, scoped read-only
checks. Arrange any necessary deletion separately; no cleanup was attempted here.

## Repository validation record

Executed on 22 December 2026 on `chore/infrastructure-bootstrap`, based on commit
`5bae17b` plus this task's uncommitted changes:

| Local check | Result |
| --- | --- |
| Existing Compose config --quiet | PASS; no containers started or recreated |
| Existing smoke script and Bash syntax | PASS |
| Unstaged and staged git diff --check | PASS |
| Environment example | PASS; unique valid names, exact resource IDs, matching issuer/region/pool |
| PowerShell examples | PASS; AST syntax parsed without execution |
| MFA session cleanup | PASS with mocked AWS/Read-Host functions on success and an identity-check failure; no STS call or real credential access |
| Documentation links, new-file whitespace and secret-pattern review | PASS |

No AWS CLI integration check was executed. Provider outcomes remain owner-reported,
and object cleanup remains unverified. No commit, push, merge or PR was created.

## Outstanding work and acceptance boundary

| Work | Status / evidence still needed |
| --- | --- |
| Resource inventory, non-secret environment example, setup/security/evidence guide | Repository-side implementation complete; local checks reported in the task handoff |
| Independent AWS revalidation and exact policy snapshots | NOT RUN in this task; owner-reported outcomes above retained without inventing artifacts |
| S3 current object count and bucket versioning | PENDING owner-supplied count and versioning status; reported listing returned no Contents field |
| Temporary S3 validation-object historical cleanup | UNVERIFIED; empty current-object listing does not prove historical versions/delete markers were removed |
| Email ownership verification | Pending explicit verification flow and email_verified evidence; Confirmed alone is insufficient |
| Authorization-code exchange and JWT validation | Pending established-library signature/JWKS validation, issuer, expiry, token_use, access-token client_id/scopes versus ID-token aud and negative cases |
| Mobile callback and PKCE | Pending exact approved callback/domain, public-client configuration, state/nonce handling, S256 verifier exchange, cancellation/replay tests and secure device token storage |
| Cognito MFA enrollment | Pending TOTP enrollment, challenge, recovery and tested-device evidence; optional configuration alone is insufficient |
| Application invitation and age enforcement | Pending approved-organization invitation, server-side 18+ eligibility and scope rules in Identity/Group; Cognito admin-only signup does not implement these rules |
| Production workload identities | Pending least-privilege workload roles, trust policies and CI/deployment OIDC; no developer profile/long-term keys in mobile/web or production containers |

No application authentication, user-provisioning automation, Terraform resources,
IAM policies or provider mutations are added by this task. Repository-side CU-009
work and local checks are complete; application/provider follow-ups and cleanup
retain their explicit status.
This document does not close FR-01/FR-02/FR-04, T-01/T-02/T-05 or release gates.

References: [STS GetSessionToken](https://docs.aws.amazon.com/cli/latest/reference/sts/get-session-token.html),
[AWS CLI environment precedence](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-envvars.html),
[Cognito email verification](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-email-phone-verification.html),
[Cognito JWT verification](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html),
[S3 HeadObject and missing-object permissions](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html).
