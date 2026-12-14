# Budget kill switch

A Cloud Run function that turns off billing on the project when the monthly budget is used up, so the API stops instead of running up a bill.

Flow: Cloud Billing budget → Pub/Sub topic `budget-alerts` → `StopBilling`. When a notification has `costAmount >= budgetAmount`, it unlinks the billing account from the project. Every paid service in the project then stops until billing is linked again by hand.

Billing data arrives hours late, so the stop happens some time after the budget is crossed, not at the exact moment.

| Variable | Meaning |
|---|---|
| `GOOGLE_CLOUD_PROJECT` | Project to disable billing on (required) |
| `DRY_RUN` | `true` logs the decision but leaves billing on, for testing |

The function's service account needs `roles/billing.projectManager` on the project (to unlink billing).

```bash
go test -race ./...
```
