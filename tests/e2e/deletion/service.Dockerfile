# Test only: the sources of this checkout on top of an image that was built before, so that nothing is downloaded.
# The locked packages must be the same in both.
ARG BASE
FROM ${BASE}
ARG SOURCE
ARG PACKAGE
USER 0
RUN rm -rf /app/circleup /app/circleup_grpc /app/circleup_db /app/circleup_events /app/${PACKAGE}
COPY packages/circleup-grpc/src/circleup_grpc /app/circleup_grpc
COPY packages/circleup-db/src/circleup_db /app/circleup_db
COPY packages/circleup-events/src/circleup_events /app/circleup_events
COPY packages/circleup-proto/src/circleup /app/circleup
COPY ${SOURCE}/src/${PACKAGE} /app/${PACKAGE}
RUN python -m compileall -q /app
USER 10001:10001
