# feat/online

| Task | Status | Notes |
| --- | --- | --- |
| CU-235: is AWS free for us | DONE | Free plan, 54.05 USD left on 29 December, until 17 February 2027. `m7i-flex.large` is allowed: 0.10075 USD an hour. A forgotten load balancer of a class used about 0.69 USD a day; Pranesh deleted it |
| CU-236: the server as code | Open | `infra/online/server.yaml` for CloudFormation instead of Terraform: AWS keeps CloudShell locked for this account, and this way no key leaves AWS. Nothing is created yet |
| CU-237: CircleUp on the server | Open | Compose, Caddy and the limits are written and checked on the laptop |
| CU-256: GitHub builds the images | DONE | All twelve were published on 29 December and can be downloaded without signing in |
| CU-257: GitHub updates the server | Open | Written, and rehearsed on a GitHub runner in every pull request. Never run on the real server |

**Images are public,** like the code (approved by Pranesh on 29 December). `scripts/ci/image.sh` stops the build if one of our folders holds a key, a secret file or a secret setting.
`publish` may write packages, and `deploy` may ask AWS for a short pass. No key is stored. All other jobs in all workflows stay read-only, and `tests/contract/test_ci.py` checks that.

**Tried on 29 December on the laptop, in front of the running demo and without an open port:** the website answers 200, plain http leads to https, the API answers 401
without sign-in, webhooks and other paths 404, the signalling of calls 401 without a token, the room API 404, and the admin portal closes the connection for a foreign
address. 70 requests at once with invented sender addresses: 49 passed and 21 were refused with 429.

**Not tried:** photos through Caddy, real certificates, and calls over the internet.

**Since 29 December `main` updates the server** (Pranesh's decision), and finished work is merged there. Found on the way: GitHub names this repository to AWS with its
ID numbers. The first version of `server.yaml` expected the plain name, so AWS would have refused every update. It is corrected, but proven only by the first real update.
