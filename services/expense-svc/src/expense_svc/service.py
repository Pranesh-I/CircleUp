"""ExpenseService RPC handlers. The contract is proto/circleup/expense/v1/expense.proto.

Override a method to implement it. Methods that are not overridden return
UNIMPLEMENTED. Raise circleup_grpc errors for expected failures.
"""
from __future__ import annotations

from circleup.expense.v1 import expense_pb2_grpc


class ExpenseService(expense_pb2_grpc.ExpenseServiceServicer):
    pass
