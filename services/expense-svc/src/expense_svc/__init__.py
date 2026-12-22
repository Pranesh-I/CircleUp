"""CircleUp expense-svc: expenses, integer minor-unit ledgers and settlements.

Owns database `expense_db` (ADR-003) and listens for private mTLS gRPC on port 50054.
"""

SERVICE_NAME = "expense-svc"
