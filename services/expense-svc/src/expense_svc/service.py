"""ExpenseService RPC handlers. The contract is proto/circleup/expense/v1/expense.proto."""
from __future__ import annotations

from circleup.expense.v1 import expense_pb2_grpc

from .app import Dependencies


class ExpenseService(expense_pb2_grpc.ExpenseServiceServicer):
    def __init__(self, dependencies: Dependencies | None) -> None:
        #: None only in a server without a lifespan, which can say what it offers but not do it.
        self._deps: Dependencies = dependencies  # type: ignore[assignment]
