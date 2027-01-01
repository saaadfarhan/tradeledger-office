# Japan Porting Plan — TradeLedger Office

Status: planning document  
Target product: TradeLedger Office for Japanese businesses  
Base codebase: Tauri 2 + React 19 + TypeScript + Rust + SQLite (current v0.2.9)  
Market: Japanese SMEs, sole proprietors, wholesalers, retailers, distributors, and multi-location traders

> This document is an engineering and product plan, not legal or tax advice. Japanese tax, invoicing, and electronic record-keeping requirements must be reviewed by a qualified Japanese tax accountant (税理士) and, where needed, a lawyer before launch.

---

## 1. Executive Summary

The existing application is an offline-first purchase, sales, inventory, and simple-accounting tool built for Pakistani trading offices. It already contains:

- Chart of accounts and party balances
- Item, brand, category, unit, and location masters
- Purchase and sale challans
- Multi-location stock movements and transfers
- Cheques, vouchers, payments, and receipts
- Reports, printing, PDF/CSV/Excel export
- User permissions, permission presets, audit log
- SQLite backup, verify, restore, export
- Local/shared-office HTTPS mode with device credentials
- Ed25519 installation approval flow
- Auto-update via GitHub Releases

Porting it to Japan is **not only a translation task**. The Japanese market requires:

1. Native Japanese UI, fonts, date/time, currency, and input behavior.
2. Consumption tax with reduced rates and correct rounding.
3. Qualified Invoice System (適格請求書等保存方式 / インボイス制度) support.
4. Japanese document types: 見積書, 注文書, 納品書, 請求書, 領収書, 伝票.
5. Customer/supplier master data separated from ledger accounts.
6. Credit terms, closing dates, payment dates, and invoice-level reconciliation (消込).
7. Bank transfer workflows instead of a cheque-first workflow.
8. Electronic Book Preservation Act (電子帳簿保存法) readiness.
9. Accounting software integration (freee, マネーフォワード, 弥生).
10. Japanese commercial packaging: contracts, privacy policy, support, activation, and legally correct product claims.

The current installation-approval mechanism also blocks self-service customer onboarding because every first administrator requires a manually signed file from the owner. That flow must be replaced by a normal commercial licence activation or a customer-controlled first-run setup.

---

## 2. Market Positioning

### Recommended positioning

**Offline-first Japanese wholesale operations and invoice management for small trading companies.**

Do not sell it as a full accounting suite or as a replacement for freee / マネーフォワード / 弥生. Sell it as:

- Purchase and sales management
- Inventory and multi-location stock control
- Japanese invoice, delivery note, quote, and receipt issuance
- Accounts receivable / accounts payable tracking
- Bank transfer and payment reconciliation
- Audit-ready local records
- Accounting software CSV/API bridge

### Primary target customers

- Small wholesalers and distributors (卸売業・商社)
- Retailers with purchasing and multiple locations (小売業)
- Sole proprietors and small corporations (個人事業主・中小企業)
- Trading companies with warehouse and store locations
- Businesses that need offline operation or local data ownership
- Companies preparing for インボイス制度 and 電子帳簿保存法 requirements

### Secondary targets

- Accounting firms (税理士事務所) that want a lightweight client-side operations tool
- IT resellers and installation partners
- Regional business associations (商工会議所, 商工会)

### Product claims that must be legally accurate

Use precise wording:

- “インボイス制度の請求書項目に対応” — only after the issued invoice fields are verified.
- “電子帳簿保存法の要件に対応” — only after the required controls and tests are complete.
- “会計ソフト連携” — state exactly which software and file formats are verified.
- Do not claim tax filing, statutory audit compliance, or official certification without proof.

---

## 3. Current Gaps

### 3.1 Localization blockers found in the codebase

| Area | Current state | Required Japan behavior |
|---|---|---|
| Timezone | `src/lib/karachi-time.ts` hardcodes `Asia/Karachi` | Configurable timezone; default `Asia/Tokyo` in Japan build |
| Currency formatting | `src/lib/formatters.ts` uses Pakistani number locale; PKR-oriented assumptions | JPY default, zero decimal places, locale-aware formatting |
| UI language | English only | Full Japanese UI with reviewed business terminology |
| Dates | Gregorian, mixed display formats | `YYYY/MM/DD` display default; Japanese display option; ISO storage |
| Input normalization | Not centralized | Convert full-width digits/Latin, trim spaces, validate Japanese fields |
| Search | Text matching only | Kanji, kana, romaji, and code search; optional furigana index |
| Fonts | Segoe UI / Selawik focus | Japanese font stack: Noto Sans JP / BIZ UDPGothic fallback |
| Printing | English templates, Pakistan-style layout | Japanese A4 business document layouts with embedded fonts |
| CSV encoding | Standard UTF-8 flow | UTF-8 with BOM and Shift_JIS option for Japanese Excel |
| Company model | Single company profile, Pakistan-style fields | Legal name, 法人番号, 登録番号, fiscal month, branches, seals, bank accounts |
| Parties | Parties are stored as ledger accounts (`party` stores account code) | Separate customer/supplier master linked to ledger accounts |
| Cheques | Cheque workflow is central | Bank transfers and invoice reconciliation are primary; cheques optional |
| Payments | Simplified payment/receipt without bill allocation | Invoice-level allocation (消込), partial payments, advances |
| Accounting | Simple vouchers, no automatic tax split | Tax categories on journal lines, consumption tax reporting |
| Onboarding | Manual owner-signed Ed25519 installation approval | Self-service licence activation or first-run admin setup |
| Updates | GitHub Releases endpoint | Japanese support site, release notes in Japanese, signed installers |

### 3.2 Legal and commercial gaps

- No Japanese terms of service / 利用規約
- No 特定商取引法 notice for online sales
- No プライバシーポリシー compliant with 個人情報保護法
- No Japanese seller invoice / 適格請求書 registration for the vendor itself
- No code-signed Windows installer for Japan
- No Japanese support channel or SLA
- No documented backup and retention policy for 電子帳簿保存法
- Live SQLite database is not encrypted; backups are plain files

---

## 4. Additional MUST-HAVE Features

These are launch blockers for a credible Japanese business product. They are grouped by priority.

Legend:

- **P0** = required before first customer shipment
- **P1** = required for competitive SME sales, may follow first pilot only if clearly disclosed
- **P2** = later expansion

---

### 4.1 P0 — Japanese Localization Foundation

#### 4.1.1 Full Japanese UI

- Extract all user-facing strings into translation catalogs.
- Add `ja-JP` catalog with reviewed terminology.
- Do not rely on raw machine translation. Review by a Japanese business user or native reviewer.
- Support Japanese typography:
  - Font stack: `"Noto Sans JP", "BIZ UDPGothic", "Yu Gothic", "Meiryo", sans-serif`
  - Avoid fixed-width layouts that break Japanese labels.
  - Use appropriate line-height and allow text wrapping without clipped labels.
  - Support Japanese punctuation and long company names.
- Keep English catalog as fallback and for international use.

#### 4.1.2 Japan default settings

Create a locale/country profile system, not hardcoded forks:

- Timezone: `Asia/Tokyo`
- Currency: `JPY`
- Currency decimals: `0`
- Date display default: `YYYY/MM/DD`
- Optional Japanese era display: 令和 (display-only; storage remains ISO Gregorian)
- Default tax system: Japan consumption tax
- Default country: Japan
- Default language: Japanese

#### 4.1.3 Number, currency, and date behavior

- Format yen as `¥1,234` or `1,234円` according to setting.
- No decimal places for JPY amounts.
- Rounding must be configurable:
  - 切り捨て (round down)
  - 切り上げ (round up)
  - 四捨五入 (round half up)
- Support rounding at line level or tax-rate subtotal level. The method must be stored on the document and shown in print/export.
- Store dates as ISO `YYYY-MM-DD`; display using configured Japanese format.
- Normalize full-width input:
  - `１２３４５６７８９０` → `1234567890`
  - `ＡＢＣ` → `ABC`
  - Trim full-width spaces where appropriate.
- Validate Japanese postal codes: `123-4567` or `1234567`.
- Validate phone numbers in Japanese formats while preserving international numbers.

#### 4.1.4 Address handling

Add structured Japanese company/partner address fields:

- 郵便番号
- 都道府県
- 市区町村
- 町名・番地
- 建物名・部屋番号
- カナ住所 optional

Support formatted output:

```text
〒123-4567
東京都渋谷区...
建物名...
会社名
部署名 担当者名 様
```

Do not require online address lookup for offline mode. Optional bundled postal-code data can be added later.

#### 4.1.5 Japanese search and input support

- Search customers, suppliers, items, and documents by:
  - Kanji
  - Katakana / Hiragana
  - Romaji
  - Code
  - Phone number
  - Invoice registration number
- Add optional furigana fields for customer and item names.
- Preserve existing fast keyboard shortcuts; add Japanese-specific validation messages.

---

### 4.2 P0 — Company and Master Data Redesign

#### 4.2.1 Company profile

Extend company profile with:

- 会社名 / 屋号
- フリガナ
- 代表者名
- 郵便番号
- 都道府県 / 市区町村 / 番地 / 建物名
- 電話番号 / FAX番号
- メールアドレス
- ウェブサイト
- 法人番号 (13 digits) and validation
- 適格請求書発行事業者登録番号 (`T` + 13 digits)
- インボイス登録状況
- 会計年度開始月 (1–12)
- 決算月
- 消費税課税事業者 / 免税事業者 flag
- 端数処理設定
- 税込 / 税抜表示設定
- 振込先口座 (multiple)
- 角印 image
- 代表印 image optional
- 書類番号プレフィックス and numbering rules
- 部署 / 支店 / 事業所

#### 4.2.2 Separate customer/supplier master from ledger accounts

Current application uses accounts as parties. Japan requires richer counterparty data and clean accounting integration.

Create a dedicated `business_partners` table:

| Field | Purpose |
|---|---|
| `id` | Internal ID |
| `code` | Partner code |
| `name` | 会社名 / 氏名 |
| `name_kana` | フリガナ |
| `honorific` | 御中 / 様 |
| `partner_type` | 得意先 / 仕入先 / 両方 |
| `postal_code` | 郵便番号 |
| `prefecture` | 都道府県 |
| `city` | 市区町村 |
| `address_line` | 番地・建物 |
| `phone` / `fax` / `email` | Contact |
| `department` / `contact_name` | 部署・担当者 |
| `corporate_number` | 法人番号 |
| `invoice_registration_number` | T + 13 digits |
| `qualified_invoice_issuer` | boolean |
| `credit_limit` | 与信限度額 |
| `closing_day` | 締日 |
| `payment_day` | 支払日 |
| `payment_method` | 振込 / 現金 / 口座振替 / その他 |
| `bank_accounts` | 振込先 |
| `ledger_account_code` | Linked 勘定科目 |
| `tax_category_default` | Default tax treatment |
| `active` | boolean |
| `notes` | Notes |

The existing account code foreign-key usage must be migrated without losing historical links.

#### 4.2.3 Japanese item master

Add:

- `jan_code` (JAN/EAN-13 or JAN-8 with check digit validation)
- `product_code` (品番 / 型番)
- `item_name_ja` and optional `item_name_kana`
- `default_tax_rate` (`10%`, `8%`, `0%`, `非課税`, `不課税`, `輸出免税`)
- `tax_included_default` flag
- `unit` with Japanese units (個, 箱, 本, 枚, セット, kg, etc.)
- `pack_size` / 入数 optional (e.g. 1箱 = 12個)
- `purchase_price`, `sale_price` with tax-included/excluded mode
- `shelf_life_days` / expiry tracking optional
- `lot_number` optional
- `stock_valuation_method` setting: 移動平均法 required for most SMEs; support implementation choice
- `barcode` support if barcode scanning is added later

#### 4.2.4 Tax categories

Support line-level and account-level tax categories:

| Category | Meaning |
|---|---|
| 課税10% | Standard consumption tax |
| 課税8% | Reduced rate: food and beverages excluding dining out, newspapers |
| 非課税 | Non-taxable transactions |
| 不課税 | Outside scope of consumption tax |
| 輸出免税 | Export exempt |
| 課税売上 | Taxable sales reporting classification |
| 課税仕入 | Taxable purchase reporting classification |

Each item, document line, and journal line must store the tax category. Invoice totals must split amounts and tax by rate.

---

### 4.3 P0 — Qualified Invoice System (インボイス制度)

The application must produce invoices that contain the legally required fields for a qualified invoice.

#### 4.3.1 Required invoice fields

1. Issuer name and address
2. Issuer registration number: `T` + 13 digits
3. Transaction date
4. Transaction description
5. Amount by tax rate
6. Consumption tax amount by tax rate
7. Recipient name (宛名)
8. Document number
9. Optional but recommended: bank transfer details, payment due date, closing date, remarks, contact person

#### 4.3.2 Invoice behaviors

- Validate issuer registration number format.
- Validate customer registration number format when stored.
- Show a warning if issuing an invoice while the issuer has no valid registration number.
- Warn if a supplier/customer claims qualified invoice treatment but has no valid registration number stored.
- Store a snapshot of issuer/customer address, registration number, and tax settings on issued documents. Do not let later master edits change historical invoices.
- Support mixed 10% and 8% lines on one invoice.
- Print tax subtotals separately by rate.
- Support tax-included and tax-excluded document modes.
- Support cancellation (取消), void (無効), and credit note (赤伝 / クレジットノート).
- Maintain unique, sequential document numbers per document type and fiscal year.
- Never reuse a voided document number.
- Keep an immutable copy of the issued invoice and PDF output.

#### 4.3.3 Japanese document types

Add structured document types:

- 見積書 (quote)
- 注文書 / 発注書 (purchase order)
- 注文請書 (order acceptance)
- 納品書 (delivery note)
- 検収書 optional
- 売上伝票 / 売上帳
- 仕入伝票
- 請求書 (invoice)
- 領収書 (receipt)
- 支払通知書 (payment notice)
- 返品伝票 / 赤伝
- 振込依頼書 optional
- 移動伝票 / 在庫移動票

Each document must support:

- Draft → approved → issued → cancelled state
- Related source documents (quote → order → delivery → invoice)
- PDF output
- Print output
- Audit history

#### 4.3.4 Closing, payment terms, and invoice generation

Add Japanese B2B terms:

- 締日 (e.g. 月末締, 20日締)
- 支払日 (e.g. 翌月末日, 翌月20日)
- 支払条件 text
- 得意先別締日
- Bulk invoice generation by customer and closing period
- Grouping of delivery notes into one invoice
- Partial billing option
- Carry-over of unpaid balances
- Payment due alerts

#### 4.3.5 Receipt issuance

- 領収書 fields:
  - 宛名
  - 但し書き
  - 金額
  - 発行日
  - 発行者情報
  - 登録番号
  - 収入印紙 handling notice where needed
- A receipt must be linked to a payment/allocation record.
- Reissue must be tracked; cannot silently duplicate a numbered receipt.
- Do not automatically label a receipt as tax-exempt or stamp-duty-exempt without legal review.

---

### 4.4 P0 — Japanese Accounting and Journal Support

The current app is intentionally a simplified system and does not automatically create accounting vouchers from challans. Japanese customers will expect tax-aware bookkeeping and integration with their accounting software.

#### 4.4.1 Japanese chart of accounts

Provide a default template including at least:

- 現金
- 普通預金
- 当座預金
- 売掛金
- 買掛金
- 未収入金
- 未払金
- 前払金
- 前受金
- 商品
- 仕掛品 optional
- 売上高
- 仕入高
- 返品調整
- 消耗品費
- 事務用品費
- 通信費
- 旅費交通費
- 地代家賃
- 水道光熱費
- 広告宣伝費
- 支払手数料
- 給与
- 法定福利費
- 預り金
- 仮払消費税
- 仮受消費税
- 未払消費税
- 事業主貸 / 事業主借 for sole proprietors
- 元入金 for sole proprietors
- 資本金
- 利益剰余金

Users must be able to create, edit, archive, and map accounts.

#### 4.4.2 Journal lines and tax split

Extend voucher lines with:

- `tax_category`
- `tax_rate`
- `tax_amount`
- `tax_included` flag
- `counterpart_account`
- `partner_id`
- `document_type`
- `source_document_id`
- `tax_split_account` options

Support automatic tax split when posting qualifying transactions:

- Tax-included purchase/sale → separate 仮払消費税 or 仮受消費税
- Tax-excluded purchase/sale → calculate tax separately
- Reduced-rate transactions tracked by category

The user must be able to review and edit the generated journal before posting.

#### 4.4.3 Accounting software export

Implement and verify export formats for at least:

| Software | Export target | Requirement |
|---|---|---|
| freee | 仕訳CSV / API later | Verified import file |
| マネーフォワード クラウド会計 | 仕訳CSV | Verified import file |
| 弥生会計 | 仕訳データ | Verified import file |
| Generic | UTF-8 CSV and Shift_JIS CSV | Documented column mapping |

Export must include:

- 日付
- 借方勘定科目
- 借方金額
- 貸方勘定科目
- 貸方金額
- 摘要
- 税区分
- 取引先
- 伝票番号
- 書類番号

Required encoding behaviors:

- UTF-8 with BOM for modern tools
- Shift_JIS + CRLF for Japanese Excel workflows where needed
- Test for mojibake with Japanese company names, kana, and symbols

#### 4.4.4 Consumption tax reports

Add reports:

- 消費税集計表
- 課税売上高 by rate
- 課税仕入高 by rate
- 仮受消費税 / 仮払消費税
- 納付税額概算
- 軽減税率対象取引一覧
- インボイス登録番号未登録取引一覧
- 税区分未設定取引一覧

These are management reports, not official tax filings.

---

### 4.5 P0 — Payments, Bank Transfers, and Reconciliation (消込)

Cheques are uncommon in modern Japanese SME operations. Bank transfer and invoice reconciliation must become first-class features.

#### 4.5.1 Bank account master

Add:

- 金融機関名
- 金融機関コード (4 digits)
- 支店名
- 支店コード (3 digits)
- 口座種別 (普通 / 当座)
- 口座番号 (7 digits)
- 口座名義 (カタカナ)
- 振込手数料負担 (先方負担 / 当方負担)
- Default receiving/sending account
- Multiple accounts per company/branch

#### 4.5.2 Payment workflow

Add payment statuses:

- 未入金
- 一部入金
- 入金済
- 未払
- 一部支払
- 支払済
- 保留
- 取消

Add payment methods:

- 現金
- 振込
- 口座振替
- クレジットカード
- 電子マネー / QR決済
- 手形 (optional legacy)
- その他

#### 4.5.3 Invoice-level allocation (消込)

This is a hard requirement despite the current simplified-mode decision.

- Link each receipt/payment to one or more invoices.
- Support partial payment.
- Support advance payment (前受金 / 前払金) and later allocation.
- Support discount, withholding, and bank fee adjustments.
- Show remaining balance per invoice and per partner.
- Prevent over-allocation unless explicitly allowed.
- Track allocation reversal history.
- Provide 売掛金 / 買掛金 aging summaries.

#### 4.5.4 Bank transfer data export

Add a transfer instruction export:

- Select invoices or payables to pay
- Generate a transfer list
- Validate bank/branch/account formats
- Export standard Japanese bank transfer data (全銀フォーマット) where verified
- Also export human-readable CSV/Excel transfer list
- Require a confirmation step and approval before generating payment data
- Store generated file hash and operator identity in audit log

Do not let the app submit payments to a bank automatically in the initial port.

#### 4.5.5 Bank statement import

- Import CSV from Japanese banks using column mapping
- Match imported transactions to invoices/payments
- Support rule-based auto-matching
- Keep unmatched transactions visible
- Never silently mark an invoice paid

---

### 4.6 P0 — Electronic Book Preservation Act (電子帳簿保存法) Readiness

The application stores electronic transaction records. Japanese tax law may require prescribed controls for electronic records. Implement the technical controls and document how customers achieve compliance. Confirm final legal interpretation with a tax advisor.

#### 4.6.1 Record integrity (真実性)

- Append-only audit trail for issued documents, journal changes, deletions, payments, and restores.
- Hash chain or signature chain for audit events.
- Record before/after values for edits.
- No hard delete of issued business documents; use cancellation/void status.
- Store original PDF hash for every issued document.
- Record operator, timestamp, device, and action.
- Optional trusted timestamp integration (RFC 3161) or documented external timestamp workflow.
- Time synchronization warning if device clock is wrong.

#### 4.6.2 Searchability (可視性 / 検索要件)

Required search keys:

- Transaction date range
- Amount range
- Counterparty name
- Document number
- Invoice number
- Description / remarks
- Registration number

Ship indexed database fields and a clear search screen for these keys. Export search results with evidence metadata.

#### 4.6.3 Storage and retention

- Configurable retention period (default 7 years; support 10 years for certain records).
- Backup reminders and backup verification.
- Retention lock option so old records cannot be purged accidentally.
- Export package with database + documents + search index + audit log.
- Document restore procedure and restore audit event.
- Document legal treatment of paper vs electronic storage in the Japanese admin manual.

#### 4.6.4 Required internal documentation

- 電子帳簿保存法対応ガイド
- Backup and retention procedure
- Operator training checklist
- Emergency restore procedure
- Known limitations and customer responsibility statement

---

### 4.7 P0 — Approval Workflow and Internal Controls

Japanese SMEs commonly require approval before issuing quotes, invoices, purchase orders, or payments.

Implement:

- Document statuses: 下書き, 承認待ち, 承認済, 発行済, 却下, 取消
- Role-based approval rules:
  - Creator cannot approve own document unless explicitly configured
  - Amount threshold approval levels (e.g. manager / director)
  - Customer credit limit warning
  - Duplicate invoice warning
  - Register number warning
- Approval history with user, time, comment
- Permission separation:
  - Sales entry
  - Purchase entry
  - Inventory
  - Accounting
  - Approver
  - Administrator
  - Auditor / read-only
- Lock issued documents from direct edits; require cancellation/reissue workflow.

---

### 4.8 P0 — Fiscal Year and Multi-Office Support

- Add fiscal year start month to company profile.
- Reports and document numbering must respect the company fiscal year.
- Support multiple offices/branches under one company:
  - Office name
  - Address
  - Registration number if applicable
  - Bank accounts
  - Locations/warehouses
  - User assignment
- Decide whether multi-company databases are supported:
  - Minimum: one database per company, easy switch
  - Preferred for Japanese SMEs with multiple legal entities: multiple company profiles in one installation with strict data separation

---

### 4.9 P0 — Japanese Printing and PDF Output

- A4 portrait and landscape layouts.
- Embedded Japanese fonts in PDF; no dependency on viewer fonts.
- Selectable/searchable Japanese text in PDFs where technically possible.
- Correct line wrapping for Japanese text.
- Document layouts:
  - 見積書
  - 納品書
  - 請求書
  - 領収書
  - 注文書
  - 納品書兼請求書 optional
  - 支払通知書
  - 移動伝票
- Include:
  - 宛名 and 敬称
  - 発行日
  - 書類番号
  - 自社情報
  - 登録番号
  - 振込先
  - 支払期限
  - 消費税内訳 by rate
  - 備考
  - 担当者
  - 印影 image optional
  - 承認印欄 optional
  - ページ番号
- Print settings:
  - Paper size A4
  - Margins
  - Header/footer
  - Seal display toggle
  - Amount display: tax-included / tax-excluded
  - Rounding method display
- Test on Windows, macOS, Linux, and common PDF viewers.
- Provide preview before printing.
- Save generated PDF alongside document record and track hash.

---

### 4.10 P0 — Security, Privacy, and Data Protection

- Full-database encryption at rest using SQLCipher or equivalent OS keychain-backed key management.
- Encrypted backup files with password or key-file recovery.
- Backup integrity verification.
- Session timeout and re-authentication for sensitive operations.
- Password policy and rate limiting.
- Audit log for login failures, permission changes, exports, restores.
- Remove unnecessary hardware MAC-address collection or make it optional; Japanese customers may treat it as excessive personal/device data.
- Privacy policy and consent notice.
- Export and deletion workflow for personal data, respecting legal retention duties.
- No telemetry unless explicit opt-in; no hidden network calls.
- Automatic update signature verification.

---

### 4.11 P1 — Inventory and Wholesale Features

- Stock valuation report with cost method.
- 棚卸 (stocktake) workflow with input and adjustment approval.
- 入荷検品 / receiving workflow.
- 返品 / 不良在庫 handling.
- ロット番号 and 賞味期限 for food and chemicals.
- シリアル番号 optional.
- 倉庫間移動伝票.
- 店舗間移動.
- 入数 / ケース / バラ conversion.
- Reorder point and low-stock alerts.
- Negative stock prevention policy.
- Stock ledger by item, location, brand, category, and date.
- Pending purchase orders and backorders.

---

### 4.12 P1 — Japanese Reporting Suite

Add at minimum:

- 売上帳
- 仕入帳
- 売掛金残高表
- 買掛金残高表
- 入金予定表
- 支払予定表
- 得意先別売上推移
- 商品別売上・粗利
- 在庫表
- 在庫移動履歴
- 棚卸表
- 消費税集計表
- 軽減税率一覧
- インボイスチェック一覧
- 仕訳一覧
- 担当者別売上
- 拠点別売上
- CSV / Excel / PDF export with Japanese filenames and encodings

Existing reports such as Party Ledger, Trial Balance, Stock Ledger, Sales Profitability, Stock Valuation, and Aging must be relabeled and adapted to Japanese business terminology.

---

### 4.13 P1 — Communication and Distribution Features

- Email sending with PDF attachment or export to email client.
- LINE share support optional; do not make it a dependency.
- Japanese fax-friendly document layout option.
- Document send status tracking.
- Customer statement (請求明細書) bulk generation.
- Reminder templates in Japanese.
- Support for Japanese business card / company info import optional.

---

### 4.14 P1 — Onboarding and Commercial Packaging

#### Activation and licensing

Replace the current owner-signed installation approval flow with:

- Customer self-service first-run administrator setup
- Commercial licence key or signed activation file
- Offline activation fallback
- Per-company licence seat limits
- Updater signed artifacts
- Clear licence terms in Japanese

Do not require a foreign owner to sign every customer installation.

#### Japanese contracts and disclosures

Prepare Japanese versions of:

- 利用規約
- プライバシーポリシー
- 特定商取引法に基づく表記 for online sales
- サポートポリシー / 障害対応窓口
- バージョンアップ提供方針
- データバックアップに関する注意事項
- 免責事項
- 販売者情報 and 適格請求書発行事業者情報

#### Support

- Japanese email support
- Japanese setup guide
- Video or screenshot onboarding
- Backup and restore guide
- Migration guide from Excel and accounting software
- Optional paid setup and training

#### Distribution

- Signed Windows MSI/NSIS installer
- macOS build if supported
- Direct download with Japanese landing page
- Reseller/partner installer option
- Consider IT導入補助金 registration if selling to Japanese SMEs through the subsidy route; verify eligibility and vendor registration requirements.

---

## 5. Required Data Model Changes

### 5.1 New or extended tables

#### `company_profile`

Add:

- `name_kana`
- `representative_name`
- `postal_code`
- `prefecture`
- `city`
- `address_line`
- `building`
- `phone`
- `fax`
- `email`
- `website`
- `corporate_number`
- `invoice_registration_number`
- `invoice_registered`
- `fiscal_year_start_month`
- `consumption_tax_registered`
- `tax_rounding_mode`
- `tax_display_mode`
- `document_number_format`
- `seal_image_path`
- `locale`
- `timezone`
- `currency`

#### `business_partners`

Fields listed in section 4.2.2.

#### `partner_bank_accounts`

- `id`
- `partner_id`
- `bank_name`
- `bank_code`
- `branch_name`
- `branch_code`
- `account_type`
- `account_number`
- `account_holder_kana`
- `is_default`

#### `company_bank_accounts`

- Same bank fields linked to company/office.

#### `items`

Add:

- `jan_code`
- `product_code`
- `name_kana`
- `tax_category`
- `tax_rate`
- `tax_included_default`
- `pack_size`
- `stock_valuation_method`
- `expiry_days`
- `lot_required`

#### `documents`

Add:

- `document_type` (quote, order, delivery, invoice, receipt, purchase, transfer)
- `document_number`
- `status` (draft, pending_approval, approved, issued, cancelled)
- `partner_id`
- `issuer_snapshot_json`
- `customer_snapshot_json`
- `fiscal_year`
- `closing_date`
- `due_date`
- `tax_display_mode`
- `tax_rounding_mode`
- `subtotal`
- `tax_total`
- `total`
- `registration_number_snapshot`
- `source_document_id`
- `pdf_hash`
- `issued_at`
- `approved_by`
- `approved_at`
- `cancelled_at`
- `cancel_reason`

#### `document_lines`

Add:

- `tax_category`
- `tax_rate`
- `tax_amount`
- `tax_included`
- `line_subtotal`
- `line_tax`
- `line_total`
- `jan_code`
- `unit`
- `pack_size`

#### `payments` / `payment_allocations`

Add:

- `partner_id`
- `payment_method`
- `bank_account_id`
- `reference`
- `fee_amount`
- `withholding_tax_amount`
- `allocated_amount`
- `unallocated_amount`
- `status`

#### `voucher_lines`

Add:

- `tax_category`
- `tax_rate`
- `tax_amount`
- `tax_included`
- `partner_id`
- `document_id`
- `counterpart_account_code`

#### `audit_events`

Extend:

- `event_hash`
- `previous_hash`
- `device_id`
- `app_version`
- `document_id`
- `pdf_hash`
- `ip_or_network` where relevant

#### `electronic_record_retention`

- `record_type`
- `record_id`
- `issued_at`
- `retention_until`
- `locked`
- `hash`
- `timestamp_token`

### 5.2 Migration strategy

1. Create a new SQLite schema version.
2. Refuse to migrate without first creating a verified automatic safety backup.
3. Preserve all old tables and data.
4. Migrate existing account-as-party relationships to new partner records:
   - One partner per existing party account.
   - Link partner to the existing ledger account code.
   - Keep historical challan references valid.
5. Default migrated items to 10% standard tax rate with a review flag.
6. Default migrated documents to legacy status and mark “tax review required”.
7. Do not automatically delete old tables or old audit data.
8. Provide a migration verification report:
   - Row counts
   - Account/partner link count
   - Orphan references
   - Tax review queue
9. Provide rollback instructions via the safety backup.
10. Test migration on realistic data sizes and Japanese text.

---

## 6. Architecture and File-Level Porting Map

| File / Area | Work required |
|---|---|
| `src/lib/karachi-time.ts` | Replace with timezone/locale module; default `Asia/Tokyo` for Japan profile; update tests |
| `src/lib/formatters.ts` | Currency, number, date, rounding provider; JPY zero decimals; Japanese formats |
| `src/lib/report-names.ts` | Localized report names and Japanese report additions |
| `src/app/navigation.ts` | Japanese page names and permission names |
| `src/app/App.tsx` | i18n providers, locale profile, new routes, approval states |
| `src/types.ts` | Extend all DTOs and bridge methods for partners, invoices, tax, documents, banks, approvals |
| `src/api/officeBridge.ts` | Add bridge methods; keep unimplemented methods throwing explicit errors |
| `src-tauri/src/lib.rs` | Schema migrations, tax engine, document numbering, partner APIs, invoice APIs, bank transfer export, hash-chain audit, PDF hash, license activation |
| `src/features/reports/ReportsPage.tsx` | Japanese labels, new reports, Shift_JIS/CSV options, invoice/tax checks |
| `src/features/printing/PrintDocument.tsx` | Japanese A4 templates, embedded fonts, seal, tax breakdown, bank details |
| `src/features/printing/request-print.ts` | Japanese paper/A4 settings and preview flow |
| `src/features/printing/share-whatsapp.ts` | Email/LINE optional sharing; do not assume WhatsApp primary |
| `src/features/settings/SettingsPages.tsx` | Locale, currency, timezone, tax rounding, fiscal year, registration numbers, backup policy |
| `src/features/auth/SignInPage.tsx` | Replace owner approval onboarding with self-service/licence flow |
| `src/features/masters/MasterPages.tsx` | Partner master, bank master, item tax fields, Japanese validation |
| `src/features/challans/ChallanPage.tsx` | Convert to Japanese document workflow; quotes/orders/deliveries/invoices |
| `src/features/cheques/ChequePage.tsx` | Relegate cheques to optional; add bank transfer/reconciliation screens |
| `src/features/vouchers/VoucherEntryPage.tsx` | Tax categories, tax split, Japanese chart of accounts, partner selection |
| `src/features/inventory/StockPages.tsx` | Japanese labels, valuation, stocktake, pack conversion, expiry/lot optional |
| `src/features/database/DatabaseToolsPage.tsx` | Encrypted backup, retention lock, e-record export, this must not use plain backups only |
| `src/features/access/AdminPages.tsx` | Japanese role names, approval roles, remove MAC dependency from default flow |
| `src/lib/xlsx.ts` | Japanese headers, yen amounts, encoding-safe export |
| `src/lib/clipboard.ts` | Preserve full-width/Japanese text behavior |
| `src/index.css` | Japanese font stack, line-height, print styles |
| `src/assets/fonts/` | Bundle licensed Japanese font assets or rely on OS fonts with fallback; verify licenses |
| `scripts/seed-database.cjs` | Add Japanese seed database with Japanese names, items, invoices, tax rates |
| `scripts/seed-demo.cjs` | Japanese demo scenario |
| `docs/tauri-migration-inventory.md` | Update ported command list |
| `docs/` | Add Japanese user manual, compliance guide, migration guide, support FAQ |

---

## 7. Technical Design Decisions Required

### 7.1 Country and locale profiles

Do not fork the whole app. Introduce a profile layer:

```ts
type LocaleProfile = {
  locale: string;          // "ja-JP"
  timezone: string;        // "Asia/Tokyo"
  currency: "JPY";
  decimals: 0;
  datePattern: string;     // "yyyy/MM/dd"
  taxSystem: "JP-CONSUMPTION";
  numberSystem: "JP";
};
```

The database stores explicit settings per company. The UI reads labels from the `ja-JP` translation catalog. Report and print templates read locale settings from the company profile.

### 7.2 Tax calculation engine

Create a dedicated Rust module with unit tests for:

- Tax-included price → tax portion
- Tax-excluded price → tax and total
- Rounding across line/subtotal
- Mixed 10% and 8% documents
- Non-taxable and non-applicable categories
- Returns and cancellations
- Credit notes

Test vectors must include common Japanese cases:

- `¥100` at 10% tax-included = tax `¥9` under round-down? Verify expected policy.
- `¥105` at 5%? Not needed for Japan; test 8% and 10% expectations.
- 10% and 8% mixed invoice with one rounding point.
- Consumption tax rounding on invoice total vs per line.
- Negative amounts / returns.

Freeze the chosen rounding policy and document it on every invoice.

### 7.3 Document numbering

Suggested pattern:

```text
INV-2027-000001
QUO-2027-000001
DEL-2027-000001
RCP-2027-000001
PO-2027-000001
```

Rules:

- Per company/branch/document type/fiscal year
- Atomic sequence generation in a transaction
- Void numbers never reused
- Numbering changes are audited
- Existing app `ids:next` should not be used blindly for legal document numbers

### 7.4 Immutable issued documents

Issued documents and PDF hashes are stored in a separate append-only snapshot table or immutable fields. Editing an issued document creates a revision/cancellation flow. All historical print/PDF calls render from the snapshot, not current master data.

### 7.5 Offline and shared-office mode

Shared-office LAN mode can remain, but Japan may use local single-PC or Windows server setups.

Requirements:

- Local HTTPS server bind policy must be explicit and user-approved.
- Show connected client devices and allow revocation.
- Confirm firewall behavior for Windows.
- Do not expose server to public internet.
- Consider cloud sync only after the local MVP is stable; do not block launch on cloud.

### 7.6 Backups and restore

- Automatic backup before every migration and restore.
- Backup verification with row counts and integrity checks.
- Encrypted backup option.
- Restore from older app version must be blocked if schema is newer.
- Document retention locks.
- Store backup location in company settings with clear Windows/macOS paths.
- Test restore with Japanese filenames and long paths.

---

## 8. Japanese Localization Terminology

Use consistent terms:

| Current concept | Japanese term |
|---|---|
| Dashboard | ホーム / ダッシュボード |
| Company Profile | 自社情報 |
| Chart of Accounts | 勘定科目 |
| Account | 勘定科目 |
| Items | 商品 |
| Brands | ブランド |
| Categories | カテゴリ |
| Unit | 単位 |
| Location / Warehouse | 拠点 / 倉庫 |
| Pending Goods | 入荷待ち |
| Rate List | 価格表 |
| Purchase Challan | 仕入伝票 / 仕入納品書 |
| Sale Challan | 売上伝票 / 納品書 |
| Cheque Receipt | 小切手管理 (optional) |
| Payment / Receipt | 入出金 / 支払・入金 |
| Journal Voucher | 仕訳伝票 |
| Reports | 帳票 / レポート |
| User Rights | ユーザー権限 |
| Audit Log | 操作履歴 |
| Database Tools | データ管理 |
| Settings | 設定 |
| Manual | 操作マニュアル |
| Save | 保存 |
| Cancel | キャンセル |
| Delete | 削除 |
| Search | 検索 |
| Print | 印刷 |
| Export | エクスポート |
| Back | 戻る |
| Next | 次へ |
| Party | 取引先 |
| Customer | 得意先 |
| Supplier | 仕入先 |
| Due Date | 支払期限 / 支払日 |
| Payment Status | 入金状況 / 支払状況 |
| Invoice | 請求書 |
| Quote | 見積書 |
| Delivery Note | 納品書 |
| Purchase Order | 発注書 / 注文書 |
| Receipt | 領収書 |
| Tax | 消費税 |
| Tax Included | 税込 |
| Tax Excluded | 税抜 |
| Reduced Tax Rate | 軽減税率 |
| Qualified Invoice | 適格請求書 |
| Registration Number | 登録番号 |

Rules:

- Use consistent terms across UI, PDFs, help, and reports.
- Use 御中 for corporate customers and 様 for individuals; default selectable per partner.
- Avoid literal translations of “challan” in the Japanese UI; use 納品書 / 売上伝票 / 仕入伝票.
- Label “Simplified Mode” carefully. Japanese users expect billing/payment reconciliation even in a simple product.

---

## 9. Phased Delivery Plan

Estimates assume one experienced full-stack developer with part-time Japanese review and accounting review. They are planning ranges, not commitments.

### Phase 0 — Discovery and Legal Review (1–2 weeks)

- Confirm target customer profile and must-have scope.
- Review Japanese invoicing and e-record obligations with a tax accountant.
- Confirm official product names and claims.
- Decide licensing and activation model.
- Freeze tax rounding and document numbering policies.
- Create Japanese terminology glossary.

Deliverables:

- Approved scope
- Legal requirements checklist
- Data model design review
- Translation glossary
- Sample Japanese documents validated with accountant

### Phase 1 — Localization Foundation (2–3 weeks)

- i18n framework and Japanese catalog
- Locale profile system
- Timezone, currency, date, rounding settings
- Japanese font and layout fixes
- Validation and normalization helpers
- Japanese address and partner fields in forms
- Settings screens for Japan options

Exit criteria:

- App runs fully in Japanese with no untranslated critical screens.
- JPY, `Asia/Tokyo`, and `YYYY/MM/DD` work without code edits.
- Japanese text does not clip or corrupt in UI or PDF.

### Phase 2 — Master Data and Tax Engine (4–6 weeks)

- Separate partner master
- Customer/supplier credit terms
- Japanese item fields and tax categories
- Tax calculation module and tests
- Japanese chart of accounts template
- Migration from legacy account-party model
- Approval roles and permission mapping

Exit criteria:

- Mixed 10%/8% invoices calculate correctly.
- Partner balances and links survive migration.
- Tax review queue shows all unresolved records.

### Phase 3 — Japanese Documents and Invoicing (4–6 weeks)

- Document types and workflows
- Qualified invoice field validation
- Invoice numbering and snapshots
- Closing and due date logic
- Bulk invoice generation
- Receipt issuance
- PDF layouts with embedded Japanese fonts
- Print preview and stamp/seal support
- Cancellation and credit notes

Exit criteria:

- Accountant-approved sample 見積書, 納品書, 請求書, 領収書.
- Issued documents cannot be silently edited.
- Invoice PDFs are searchable and retain Japanese text correctly.

### Phase 4 — Payments, Bank Transfer, and 消込 (3–5 weeks)

- Bank account master
- Payment statuses and methods
- Invoice allocation and partial payments
- Advances and bank fee handling
- Bank transfer list and 全銀フォーマット export
- Bank CSV import and matching
- Receivables/payables aging and schedules

Exit criteria:

- Partial and multiple invoice payments reconcile correctly.
- Transfer file validated against test requirements.
- No payment status changes occur without audit events.

### Phase 5 — Electronic Record Keeping and Security (2–3 weeks)

- Append-only audit hash chain
- Document snapshot and PDF hash storage
- Search screens for legal search keys
- Retention settings and lock
- Encryption at rest decision and implementation
- Encrypted backups and restore testing
- Privacy controls and telemetry removal
- Security review

Exit criteria:

- Search by date, amount, partner, and document number works.
- Restore test passes with audit continuity.
- No plaintext backups by default if encryption is enabled.

### Phase 6 — Reports, Integrations, and Migration Testing (3–4 weeks)

- Japanese report suite
- Accounting CSV exports for freee / マネーフォワード / 弥生
- Shift_JIS and UTF-8 export validation
- Seed/demo database in Japanese
- Legacy migration verification on large datasets
- Performance testing with realistic item counts
- Cross-platform PDF and print tests

Exit criteria:

- Verified import of journal CSV into at least two accounting tools.
- Reports reconcile against source documents and tax totals.
- Migration test has zero unexplained orphan records.

### Phase 7 — Commercial Launch Readiness (2–3 weeks)

- Licence activation and offline activation
- Code-signed installers
- Japanese landing page and manuals
- Terms, privacy policy, commercial disclosures
- Support workflow and email templates
- Pilot with 3–5 Japanese businesses
- Fix pilot blockers
- Release checklist sign-off

Exit criteria:

- Pilot users can install, activate, issue compliant documents, back up, restore, and export without developer assistance.
- Support has a documented escalation path.

### Total estimated effort

Roughly 5–8 months for a small team to reach a credible Japanese pilot release, excluding long-term cloud features and full statutory accounting filing. Parallel work by a translator, designer, and Japanese accountant can shorten the calendar.

---

## 10. Acceptance Test Checklist

### 10.1 Localization

- [ ] All primary screens display Japanese with no clipped or overlapping text.
- [ ] Japanese company and customer names print correctly.
- [ ] Full-width digits and Latin input normalize correctly.
- [ ] Currency always renders in JPY with zero decimals.
- [ ] Dates display as `YYYY/MM/DD` and remain ISO in the database.
- [ ] Timezone defaults to `Asia/Tokyo`.
- [ ] Japanese fonts render on Windows, macOS, and Linux.
- [ ] CSV export opens in Japanese Excel without mojibake in both UTF-8 BOM and Shift_JIS modes.

### 10.2 Tax and invoices

- [ ] 10% standard-rate invoice calculates correctly.
- [ ] 8% reduced-rate invoice calculates correctly.
- [ ] Mixed 10%/8% invoice prints separate tax subtotals.
- [ ] Tax-included and tax-excluded modes both work.
- [ ] All rounding modes are tested and shown on documents.
- [ ] Issuer registration number is printed correctly.
- [ ] Invoice number is unique and sequential per fiscal year.
- [ ] Cancelled invoice number is never reused.
- [ ] Issued invoice snapshot does not change after master data edit.
- [ ] Credit note and return reduce balances correctly.
- [ ] Receipt links to payment and cannot be silently duplicated.

### 10.3 Partners and workflow

- [ ] Customer and supplier records include address, kana, phone, bank, closing day, and payment day.
- [ ] Corporate number and invoice registration number validate.
- [ ] Credit limit warning appears when exceeded.
- [ ] Approval workflow blocks issue until approved.
- [ ] Creator cannot self-approve under configured rules.
- [ ] Roles prevent unauthorized edits to issued documents.

### 10.4 Payments and reconciliation

- [ ] Partial payment allocates correctly to an invoice.
- [ ] One payment can allocate to multiple invoices.
- [ ] Advance payment remains unallocated until applied.
- [ ] Over-allocation is blocked by default.
- [ ] Payment reversal restores balances and writes audit event.
- [ ] Bank transfer export validates required bank fields.
- [ ] Bank statement import matches and leaves unmatched rows visible.

### 10.5 Electronic records and audit

- [ ] Audit events form a valid hash chain.
- [ ] Document PDF hash is stored at issue time.
- [ ] Search by date range, amount range, counterparty, and document number works.
- [ ] Retention lock prevents early deletion.
- [ ] Backup and restore preserve all issued documents and audit history.
- [ ] No hard delete of issued records.
- [ ] Export package contains database, PDFs, audit log, and search metadata.

### 10.6 Reports and integrations

- [ ] Trial Balance and ledgers match source transactions.
- [ ] Consumption tax summary reconciles with invoice totals.
- [ ] Journal CSV imports successfully into freee or マネーフォワード.
- [ ] Journal CSV imports successfully into 弥生 accounting format.
- [ ] Japanese aging report shows correct receivables/payables.
- [ ] Stock valuation and movement reports match opening balances, purchases, sales, transfers, and returns.

### 10.7 Security and operations

- [ ] Encrypted backup restores successfully.
- [ ] Restore refuses newer-schema backups with clear message.
- [ ] Installer is code-signed on Windows.
- [ ] Update signature verification blocks tampered updates.
- [ ] No telemetry or external network calls occur without consent.
- [ ] Customer can activate licence offline if required.
- [ ] Migration from the existing v0.2.9 database is verified with backup and rollback.

---

## 11. Launch Readiness Checklist

### Product and legal

- [ ] Japanese terms of service
- [ ] Japanese privacy policy
- [ ] 特定商取引法 notice
- [ ] Seller qualified invoice registration
- [ ] Japanese support email and response target
- [ ] Japanese manuals and backup guide
- [ ] E-record management guide
- [ ] Clearly stated product limitations
- [ ] Tax accountant review of invoice and tax features

### Engineering

- [ ] Code-signed Windows installer
- [ ] macOS package if supported
- [ ] Signed auto-update manifest
- [ ] Crash-free pilot on clean Windows 10/11 systems
- [ ] Japanese PDF/print verification
- [ ] Backup/restore drill
- [ ] Migration drill from legacy database
- [ ] Data encryption decision implemented
- [ ] Production telemetry disabled by default
- [ ] Rollback plan

### Go-to-market

- [ ] Japanese landing page
- [ ] Demo video or interactive demo database
- [ ] Pricing and licence terms in JPY
- [ ] Reseller/setup partner terms
- [ ] IT導入補助金 eligibility review if pursuing that channel
- [ ] 3–5 pilot customers with feedback
- [ ] Support ticket template and escalation path

---

## 12. Out of Scope for Initial Japan Port

Do not block launch on these unless committed to a separate project:

- Full statutory tax return filing
- Payroll and social insurance calculation
- Year-end adjustment (年末調整)
- e-Tax direct filing
- Bank API payment submission
- MyNumber collection or storage
- Full manufacturing BOM and production management
- POS integration with physical registers
- Full cloud multi-location synchronization
- Marketplace integration
- Native mobile applications
- Full ERP features

---

## 13. Open Decisions

The owner must decide before implementation starts:

1. **Licensing model**: perpetual licence, annual subscription, or both.
2. **Target segment first**: wholesale distributors, small retailers, or sole proprietors.
3. **Primary platform**: Windows only or Windows + macOS.
4. **Accounting integration priority**: freee, マネーフォワード, or 弥生 first.
5. **Bank transfer format**: direct 全銀フォーマット export or bank-specific CSV first.
6. **Encryption at rest**: mandatory SQLCipher or optional encrypted business database.
7. **Multi-company support**: single company per database or multiple legal entities.
8. **Cloud sync**: explicitly out of scope for v1 unless required by pilot customers.
9. **Support model**: self-serve documentation only or paid setup/support.
10. **Reseller/channel**: direct sales only or partner implementation.
11. **Japanese font assets**: bundle Noto Sans JP / BIZ UDPGothic or rely on OS fonts with fallback.
12. **Official legal claims**: exact wording for インボイス制度 and 電子帳簿保存法 support.

---

## 14. Final Recommendation

Build the Japan port in this order:

1. Correct locale, currency, timezone, fonts, and Japanese UI.
2. Separate partners from ledger accounts and add Japanese tax categories.
3. Implement Japanese invoices, receipts, delivery notes, quotes, and tax breakdown.
4. Restore invoice-level payment allocation and add bank transfer workflows.
5. Add immutable issued-document snapshots, audit hash chain, retention, and encrypted backups.
6. Add accounting exports and Japanese reports.
7. Replace manual installation approval with commercial activation.
8. Complete legal documents, signed installers, Japanese support, and pilot validation.

The product can win a niche in Japan only if the invoicing, consumption tax, closing/payment terms, reconciliation, and electronic record controls are treated as first-class features. Translation alone will not be competitive.
