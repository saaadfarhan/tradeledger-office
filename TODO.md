# TODOs and known gaps

## Completed safe improvements

- [x] Preserve before/after audit snapshots for edits and deletes of vouchers, challans, cheques, accounts, items, and stock records.
- [x] Show a dismissible, non-blocking advisory for manual vouchers that match a challan or cleared cheque by party, date, and amount.
- [x] Show opening debit/credit totals and their difference in the existing database integrity check.
- [x] Preserve existing item brand/category values during startup migration and avoid writing placeholder item values.
- [x] Restore a validated SQLite database on the local host after taking a safety backup, with rollback on failure.
- [x] Record challan line amount differences as warnings without changing or rejecting saved values.

## Known gaps

- Invoice-level payment allocation and due-date-based aging are not implemented.
- Inventory is quantity-based; FIFO/average-cost valuation and automatic cost-of-goods-sold posting are not implemented.
- Offline shared-office change merging is not implemented.
- Restore currently accepts only SQLite files stamped with the current schema version; files with another version are rejected.
