# Experiment: Debian instead of Alpine for the Python images

Branch `experiment/debian-images`, based on `feat/group`. **Not for merging** without approval by Pranesh.
Status: **paused** on 23 December 2026, because of the 27 December deadline. V1 keeps Alpine. Nothing was built or measured.

**Question.** protobuf has no compiled package for Alpine, so the images use its pure-Python version. Does the
compiled one on Debian make `AuthorizeSessions` (CU-040) answer 500 sessions well within one second?

**Change.** Base image `python:3.13-slim-trixie`, pinned by digest, for the eight services, the gateway and the test
image. The dependency locks, the application code and all limits stay the same.

| Compared, with the same work on both | How |
| --- | --- |
| Response time | `test_500_sessions_in_500_organizations` and `test_batch_of_500_is_fast_and_in_order`, both images in turn, on an idle computer and under the same fixed load |
| Memory | Every service container, idle and after the same requests, in a separate Compose project |
| Size | Each image, and all nine together, because they share layers |
| Security | The existing Trivy check: no fixable HIGH or CRITICAL finding. Also all findings without a fix |
| Behaviour | The full test suite and the stack check |

The experiment builds images under its own names. `circleup/*:dev` belongs to the development stack.
