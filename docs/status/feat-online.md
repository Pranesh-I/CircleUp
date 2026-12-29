# feat/online

| Task | Status | Notes |
| --- | --- | --- |
| CU-235: is AWS free for us | Open | Waits for the amount and the expiry date of the credits |
| CU-236: the server as code | Open | Written. Nothing was created on AWS. Creating it needs the credits, a price and a yes |
| CU-237: CircleUp on the server | Open | Compose, Caddy and the limits are written and checked on the laptop |
| CU-256: GitHub builds the images | Open | Every pull request builds and checks all twelve. A merge into the release branch publishes them. Open until the first run has passed |

**Images are public,** like the code (approved by Pranesh on 29 December). `scripts/ci/image.sh` stops the build if one of our folders holds a key, a secret file or a secret setting.
One job, `publish`, may write packages. All other jobs in all workflows stay read-only, and `tests/contract/test_ci.py` checks that.

**Tried on 29 December on the laptop, in front of the running demo and without an open port:** the website answers 200, plain http leads to https, the API answers 401
without sign-in, webhooks and other paths 404, the signalling of calls 401 without a token, the room API 404, and the admin portal closes the connection for a foreign
address. 70 requests at once with invented sender addresses: 49 passed and 21 were refused with 429.

**Not tried:** photos through Caddy, real certificates, and calls over the internet.
