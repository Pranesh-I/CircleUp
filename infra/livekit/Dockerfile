# LiveKit v1.14.1 from its official source, with a patched Go and network library. The official image of 16 December 2026
# has 12 fixable HIGH vulnerabilities. Go back to an official image as soon as one passes the scan.
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
RUN apk add --no-cache git
WORKDIR /src
# The commit of the tag v1.14.1. Git verifies the content against it.
ARG COMMIT=8a74bad9688b94282ffb8f511a1f6645738886d1
RUN git init -q && git fetch -q --depth 1 https://github.com/livekit/livekit.git "$COMMIT" && git checkout -q "$COMMIT"
ENV GOTOOLCHAIN=local CGO_ENABLED=0 GOFLAGS=-mod=mod
# Go checks every module against the public checksum database.
RUN go get golang.org/x/net@v0.64.0 && go mod verify && go build -p 2 -trimpath -ldflags="-s -w" -o /livekit-server ./cmd/server
COPY healthcheck.go /healthcheck/main.go
RUN go build -trimpath -ldflags="-s -w" -o /healthcheck/healthcheck /healthcheck/main.go

# Has the shell that the entrypoint needs.
FROM cgr.dev/chainguard/wolfi-base@sha256:0832f44406b8c9adac5783a829e2cae1daa7a7f32f56e61135f13151995385fc
COPY --from=build /livekit-server /healthcheck/healthcheck /
COPY --from=build /src/LICENSE /src/NOTICE /licenses/livekit/
USER 10001:10001
ENTRYPOINT ["/livekit-server"]
