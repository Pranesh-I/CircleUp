"""Process entrypoint: `python -m expense_svc`.

The shared platform provides mTLS, workload authorization, health, error
mapping, logging and graceful shutdown.
"""
from __future__ import annotations

from circleup.expense.v1 import expense_pb2_grpc
from circleup_grpc import run

from . import SERVICE_NAME
from .service import ExpenseService

REGISTRARS = (
    lambda server: expense_pb2_grpc.add_ExpenseServiceServicer_to_server(ExpenseService(), server),
)
SERVICE_NAMES = ("circleup.expense.v1.ExpenseService",)


def main() -> None:
    run(REGISTRARS, service_names=SERVICE_NAMES, expected_service=SERVICE_NAME)


if __name__ == "__main__":
    main()
