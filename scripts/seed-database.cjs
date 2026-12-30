const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const Database = require('better-sqlite3')
const PASSWORD_HASH_ITERATIONS = 600_000
const DATABASE_SCHEMA_VERSION = 1

function openOfficeDatabase(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const db = new Database(filePath)
  db.pragma('foreign_keys = ON')
  db.pragma('journal_mode = WAL')
  let currentAuditActor = 'system'
  db.function('audit_actor', () => currentAuditActor)
  initializeSchema(db)
  return createOfficeStore(db, (username) => { currentAuditActor = username || 'system' })
}

function initializeSchema(db) {
  const hadPermissionPresetTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_permission_presets'").get())
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, address TEXT NOT NULL,
      phone TEXT NOT NULL, fiscal_year TEXT NOT NULL, logo_path TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, permissions TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      mac_address TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS authorized_devices (
      device_id TEXT PRIMARY KEY, username TEXT NOT NULL, name TEXT NOT NULL,
      certificate_fingerprint TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS app_security (
      id INTEGER PRIMARY KEY CHECK (id = 1), admin_tools_password_hash TEXT NOT NULL DEFAULT ''
    );
    INSERT OR IGNORE INTO app_security(id, admin_tools_password_hash) VALUES (1, '');
    CREATE TABLE IF NOT EXISTS user_permission_presets (
      name TEXT PRIMARY KEY, description TEXT NOT NULL, permissions TEXT NOT NULL
    );
    -- Legacy classification columns stay in SQLite for compatibility with
    -- existing files; active account and report behavior must not depend on them.
    CREATE TABLE IF NOT EXISTS accounts (
      code TEXT PRIMARY KEY, description TEXT NOT NULL, parent_code TEXT,
      opening_balance NUMERIC NOT NULL DEFAULT 0, opening_balance_side TEXT NOT NULL DEFAULT 'DEBIT',
      account_type TEXT NOT NULL DEFAULT 'UNCLASSIFIED', phone_no TEXT NOT NULL DEFAULT '',
      ntn_number TEXT NOT NULL DEFAULT '', mobile_no TEXT NOT NULL DEFAULT '', gst_no TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '', party_type TEXT NOT NULL DEFAULT '', cash_bank TEXT NOT NULL DEFAULT '',
      bank_name TEXT NOT NULL DEFAULT '', bank_branch TEXT NOT NULL DEFAULT '',
      system_managed INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (parent_code) REFERENCES accounts(code)
    );
    CREATE TABLE IF NOT EXISTS items (
      code TEXT PRIMARY KEY, description TEXT NOT NULL, unit TEXT NOT NULL,
      item_rate NUMERIC NOT NULL DEFAULT 0, sale_rate NUMERIC NOT NULL, purchase_rate NUMERIC NOT NULL,
      brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS item_brands (name TEXT PRIMARY KEY COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS item_categories (name TEXT PRIMARY KEY COLLATE NOCASE, description TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS item_units (name TEXT PRIMARY KEY COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS item_brand_assignments (item_code TEXT NOT NULL, brand TEXT NOT NULL, PRIMARY KEY(item_code, brand), FOREIGN KEY(item_code) REFERENCES items(code) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS item_category_assignments (item_code TEXT NOT NULL, category TEXT NOT NULL, PRIMARY KEY(item_code, category), FOREIGN KEY(item_code) REFERENCES items(code) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS locations (name TEXT PRIMARY KEY COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS banks (
      code TEXT PRIMARY KEY, name TEXT NOT NULL, account_number TEXT,
      opening_balance NUMERIC NOT NULL DEFAULT 0, address TEXT, phone TEXT,
      ledger_account_code TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS cheques (
      number TEXT PRIMARY KEY, bank_code TEXT NOT NULL, received_date TEXT NOT NULL DEFAULT '', cheque_date TEXT NOT NULL,
      party TEXT NOT NULL, amount NUMERIC NOT NULL, status TEXT NOT NULL, manual_id TEXT,
      direction TEXT NOT NULL DEFAULT '', bank_account_code TEXT NOT NULL DEFAULT '', bank_account_number TEXT NOT NULL DEFAULT '', cleared_date TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS cheque_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cheque_number TEXT NOT NULL,
      status TEXT NOT NULL, changed_at TEXT NOT NULL,
      FOREIGN KEY (cheque_number) REFERENCES cheques(number)
    );
    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, event_time TEXT NOT NULL,
      username TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT, event_time TEXT NOT NULL, username TEXT NOT NULL,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL,
      before_json TEXT, after_json TEXT
    );
    CREATE TABLE IF NOT EXISTS challans (
      number TEXT PRIMARY KEY, type TEXT NOT NULL, date TEXT NOT NULL, party TEXT NOT NULL,
      location TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', total NUMERIC NOT NULL,
      add_on NUMERIC NOT NULL DEFAULT 0, reduction NUMERIC NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL DEFAULT '', payment_status TEXT NOT NULL DEFAULT 'UNPAID',
      voucher_number TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS challan_lines (
      challan_number TEXT NOT NULL, line_number INTEGER NOT NULL, item_code TEXT, item_label TEXT,
      quantity NUMERIC NOT NULL, rate NUMERIC NOT NULL, amount NUMERIC NOT NULL,
      purchase_rate NUMERIC NOT NULL DEFAULT 0, purchase_rate_percent NUMERIC NOT NULL DEFAULT 0,
      sale_rate NUMERIC NOT NULL DEFAULT 0, sale_rate_percent NUMERIC NOT NULL DEFAULT 0,
      discount_percent NUMERIC NOT NULL DEFAULT 0, discount_amount NUMERIC NOT NULL DEFAULT 0,
      brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (challan_number, line_number),
      CHECK (item_code IS NOT NULL OR item_label IS NOT NULL),
      FOREIGN KEY (challan_number) REFERENCES challans(number),
      FOREIGN KEY (item_code) REFERENCES items(code)
    );
    CREATE TABLE IF NOT EXISTS vouchers (
      number TEXT PRIMARY KEY, date TEXT NOT NULL, narration TEXT, reference TEXT,
      voucher_type TEXT NOT NULL DEFAULT 'VOUCHER', payment_method TEXT NOT NULL DEFAULT '', cheque_number TEXT NOT NULL DEFAULT '',
      is_auto INTEGER NOT NULL DEFAULT 0, source_challan TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS payment_allocations (
      voucher_number TEXT NOT NULL, challan_number TEXT NOT NULL,
      allocated_amount NUMERIC NOT NULL DEFAULT 0, reversed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT '', PRIMARY KEY (voucher_number, challan_number)
    );
    CREATE TABLE IF NOT EXISTS voucher_lines (
      voucher_number TEXT NOT NULL, line_number INTEGER NOT NULL, account_code TEXT NOT NULL,
      debit NUMERIC NOT NULL, credit NUMERIC NOT NULL,
      narration TEXT NOT NULL DEFAULT '',
      system_generated INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (voucher_number, line_number),
      FOREIGN KEY (voucher_number) REFERENCES vouchers(number),
      FOREIGN KEY (account_code) REFERENCES accounts(code)
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, document TEXT NOT NULL,
      type TEXT NOT NULL, item_code TEXT NOT NULL, location TEXT NOT NULL,
      quantity NUMERIC NOT NULL, rate NUMERIC NOT NULL, amount NUMERIC NOT NULL,
      FOREIGN KEY (item_code) REFERENCES items(code)
    );
    CREATE TABLE IF NOT EXISTS stock_transfers (
      transfer_id TEXT PRIMARY KEY, transfer_date TEXT NOT NULL, item_code TEXT NOT NULL,
      from_location TEXT NOT NULL, to_location TEXT NOT NULL, quantity NUMERIC NOT NULL,
      FOREIGN KEY (item_code) REFERENCES items(code)
    );
    CREATE TABLE IF NOT EXISTS sync_operations (
      operation_id TEXT PRIMARY KEY, origin_device TEXT NOT NULL, sequence_number INTEGER NOT NULL,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, operation_type TEXT NOT NULL,
      payload TEXT NOT NULL, created_at TEXT NOT NULL, content_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_conflicts (
      conflict_id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
      local_operation_id TEXT NOT NULL, remote_operation_id TEXT NOT NULL, status TEXT NOT NULL,
      local_payload TEXT NOT NULL, remote_payload TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS id_sequences (entity TEXT PRIMARY KEY, last_number INTEGER NOT NULL);
  `)
  // Remove the legacy Stock Type field/table from existing databases too.
  const legacyItemColumns = db.prepare('PRAGMA table_info(items)').all()
  if (legacyItemColumns.some((column) => column.name === 'stock_type')) {
    db.exec('ALTER TABLE items DROP COLUMN stock_type')
  }
  db.exec('DROP TABLE IF EXISTS stock_types')
  const transferColumns = db.prepare('PRAGMA table_info(stock_transfers)').all().map((column) => column.name)
  if (!transferColumns.includes('brand')) db.exec("ALTER TABLE stock_transfers ADD COLUMN brand TEXT NOT NULL DEFAULT ''")
  if (!transferColumns.includes('category')) db.exec("ALTER TABLE stock_transfers ADD COLUMN category TEXT NOT NULL DEFAULT ''")
  for (const table of ['users', 'user_permission_presets']) {
    const rows = db.prepare(`SELECT rowid, permissions FROM ${table}`).all()
    const update = db.prepare(`UPDATE ${table} SET permissions=? WHERE rowid=?`)
    for (const row of rows) {
      const aliases = { Home: 'Overview', Voucher: 'Journal Voucher', 'Search Payment': 'Payment / Receipt (view only)' }
      const permissions = [...new Set(String(row.permissions || '').split('\u001f').filter((permission) => permission && permission !== 'Stock Types').map((permission) => aliases[permission] || permission))]
      if (permissions.join('\u001f') !== String(row.permissions || '')) update.run(permissions.join('\u001f'), row.rowid)
    }
  }
  db.prepare("DELETE FROM audit_events WHERE action LIKE 'STOCK_TYPE_%'").run()
  const userTableColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
  if (!userTableColumns.includes('is_admin')) {
    db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0')
    const legacyAdmin = db.prepare("SELECT username FROM users WHERE instr(permissions, 'User Rights') > 0 ORDER BY rowid LIMIT 1").get()
    if (legacyAdmin) db.prepare('UPDATE users SET is_admin=1 WHERE username=?').run(legacyAdmin.username)
  }
  if (!hadPermissionPresetTable) {
    const insertPreset = db.prepare('INSERT INTO user_permission_presets(name, description, permissions) VALUES (?, ?, ?)')
    for (const preset of [
      ['Sales operator', 'Enter sale challans and review related records.', ['Chart of Accounts', 'Items', 'Sale Challans', 'Payment / Receipt (view only)', 'Reports']],
      ['Purchase operator', 'Enter purchase challans and review related records.', ['Chart of Accounts', 'Items', 'Purchase Challans', 'Payment / Receipt (view only)', 'Reports']],
      ['Cashier / payments', 'Record payments, receipts, and cheque details.', ['Chart of Accounts', 'Cheque Register', 'Payment / Receipt', 'Reports']],
      ['Inventory operator', 'Maintain stock setup, opening stock, and transfers.', ['Items', 'Categories', 'Locations', 'Item Opening Balances', 'Transfer', 'Reports']],
    ]) insertPreset.run(preset[0], preset[1], preset[2].join('\u001f'))
  }

  // Normalize presets inserted above as well as existing user permissions.
  for (const table of ['users', 'user_permission_presets']) {
    const rows = db.prepare(`SELECT rowid, permissions FROM ${table}`).all()
    const update = db.prepare(`UPDATE ${table} SET permissions=? WHERE rowid=?`)
    for (const row of rows) {
      const aliases = { Home: 'Overview', Voucher: 'Journal Voucher', 'Search Payment': 'Payment / Receipt (view only)' }
      const permissions = [...new Set(String(row.permissions || '').split('\u001f').filter(Boolean).map((permission) => aliases[permission] || permission))]
      if (permissions.join('\u001f') !== String(row.permissions || '')) update.run(permissions.join('\u001f'), row.rowid)
    }
  }

  const columns = db.prepare('PRAGMA table_info(cheques)').all().map((column) => column.name)
  if (!columns.includes('manual_id')) db.exec('ALTER TABLE cheques ADD COLUMN manual_id TEXT')
  if (!columns.includes('direction')) db.exec("ALTER TABLE cheques ADD COLUMN direction TEXT NOT NULL DEFAULT ''")
  if (!columns.includes('bank_account_code')) db.exec("ALTER TABLE cheques ADD COLUMN bank_account_code TEXT NOT NULL DEFAULT ''")
  if (!columns.includes('bank_account_number')) db.exec("ALTER TABLE cheques ADD COLUMN bank_account_number TEXT NOT NULL DEFAULT ''")
  if (!columns.includes('received_date')) db.exec("ALTER TABLE cheques ADD COLUMN received_date TEXT NOT NULL DEFAULT ''")
  if (!columns.includes('cleared_date')) db.exec("ALTER TABLE cheques ADD COLUMN cleared_date TEXT NOT NULL DEFAULT ''")
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
  if (!userColumns.includes('mac_address')) db.exec("ALTER TABLE users ADD COLUMN mac_address TEXT NOT NULL DEFAULT ''")
  const bankColumns = db.prepare('PRAGMA table_info(banks)').all().map((column) => column.name)
  if (!bankColumns.includes('ledger_account_code')) db.exec("ALTER TABLE banks ADD COLUMN ledger_account_code TEXT NOT NULL DEFAULT ''")
  db.exec("UPDATE cheques SET bank_account_code=(SELECT ledger_account_code FROM banks WHERE banks.code=cheques.bank_code) WHERE bank_account_code='' AND EXISTS(SELECT 1 FROM banks WHERE banks.code=cheques.bank_code AND ledger_account_code<>'')")
  if (db.prepare('PRAGMA foreign_key_list(cheques)').all().some((row) => row.table === 'banks')) {
    db.pragma('foreign_keys = OFF')
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE cheque_status_history RENAME TO cheque_status_history_legacy;
      ALTER TABLE cheques RENAME TO cheques_legacy;
      CREATE TABLE cheques (number TEXT PRIMARY KEY, bank_code TEXT NOT NULL DEFAULT '', received_date TEXT NOT NULL DEFAULT '', cheque_date TEXT NOT NULL, party TEXT NOT NULL, amount NUMERIC NOT NULL, status TEXT NOT NULL, manual_id TEXT, direction TEXT NOT NULL DEFAULT '', bank_account_code TEXT NOT NULL DEFAULT '', bank_account_number TEXT NOT NULL DEFAULT '', cleared_date TEXT NOT NULL DEFAULT '');
      INSERT INTO cheques(number,bank_code,received_date,cheque_date,party,amount,status,manual_id,direction,bank_account_code,bank_account_number,cleared_date) SELECT number,bank_code,received_date,cheque_date,party,amount,status,manual_id,direction,bank_account_code,bank_account_number,cleared_date FROM cheques_legacy;
      CREATE TABLE cheque_status_history (id INTEGER PRIMARY KEY AUTOINCREMENT, cheque_number TEXT NOT NULL, status TEXT NOT NULL, changed_at TEXT NOT NULL, FOREIGN KEY (cheque_number) REFERENCES cheques(number));
      INSERT INTO cheque_status_history SELECT id,cheque_number,status,changed_at FROM cheque_status_history_legacy;
      DROP TABLE cheque_status_history_legacy;
      DROP TABLE cheques_legacy;
      COMMIT;`)
    db.pragma('foreign_keys = ON')
  }
  const voucherColumns = db.prepare('PRAGMA table_info(vouchers)').all().map((column) => column.name)
  if (!voucherColumns.includes('voucher_type')) db.exec("ALTER TABLE vouchers ADD COLUMN voucher_type TEXT NOT NULL DEFAULT 'VOUCHER'")
  if (!voucherColumns.includes('payment_method')) db.exec("ALTER TABLE vouchers ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''")
  if (!voucherColumns.includes('cheque_number')) db.exec("ALTER TABLE vouchers ADD COLUMN cheque_number TEXT NOT NULL DEFAULT ''")
  if (!voucherColumns.includes('is_auto')) db.exec("ALTER TABLE vouchers ADD COLUMN is_auto INTEGER NOT NULL DEFAULT 0")
  if (!voucherColumns.includes('source_challan')) db.exec("ALTER TABLE vouchers ADD COLUMN source_challan TEXT NOT NULL DEFAULT ''")
  const voucherLineColumns = db.prepare('PRAGMA table_info(voucher_lines)').all().map((column) => column.name)
  const legacyVoucherLineMethods = !voucherLineColumns.includes('payment_method')
  if (legacyVoucherLineMethods) db.exec("ALTER TABLE voucher_lines ADD COLUMN payment_method TEXT NOT NULL DEFAULT ''")
  if (!voucherLineColumns.includes('cheque_number')) db.exec("ALTER TABLE voucher_lines ADD COLUMN cheque_number TEXT NOT NULL DEFAULT ''")
  if (!voucherLineColumns.includes('narration')) db.exec("ALTER TABLE voucher_lines ADD COLUMN narration TEXT NOT NULL DEFAULT ''")
  if (!voucherLineColumns.includes('system_generated')) db.exec("ALTER TABLE voucher_lines ADD COLUMN system_generated INTEGER NOT NULL DEFAULT 0")
  const accountColumns = db.prepare('PRAGMA table_info(accounts)').all().map((column) => column.name)
  if (!accountColumns.includes('opening_balance_side')) db.exec("ALTER TABLE accounts ADD COLUMN opening_balance_side TEXT NOT NULL DEFAULT 'DEBIT'")
  if (!accountColumns.includes('account_type')) db.exec("ALTER TABLE accounts ADD COLUMN account_type TEXT NOT NULL DEFAULT 'UNCLASSIFIED'")
  for (const [column, definition] of [['phone_no', "TEXT NOT NULL DEFAULT ''"], ['ntn_number', "TEXT NOT NULL DEFAULT ''"], ['mobile_no', "TEXT NOT NULL DEFAULT ''"], ['gst_no', "TEXT NOT NULL DEFAULT ''"], ['address', "TEXT NOT NULL DEFAULT ''"], ['party_type', "TEXT NOT NULL DEFAULT ''"], ['cash_bank', "TEXT NOT NULL DEFAULT ''"], ['bank_name', "TEXT NOT NULL DEFAULT ''"], ['bank_branch', "TEXT NOT NULL DEFAULT ''"], ['system_managed', "INTEGER NOT NULL DEFAULT 0"]]) {
    if (!accountColumns.includes(column)) db.exec(`ALTER TABLE accounts ADD COLUMN ${column} ${definition}`)
  }
  if (legacyVoucherLineMethods) {
    const legacyJournalVouchers = db.prepare("SELECT number, payment_method AS paymentMethod, cheque_number AS chequeNumber FROM vouchers WHERE voucher_type='JOURNAL VOUCHER' AND payment_method IN ('CASH','CHEQUE')").all()
    const linesForVoucher = db.prepare('SELECT line_number AS lineNumber, account_code AS accountCode FROM voucher_lines WHERE voucher_number=? ORDER BY line_number')
    const chequeBankAccount = db.prepare('SELECT bank_account_code AS accountCode FROM cheques WHERE number=?')
    const cashAccountLine = db.prepare("SELECT vl.line_number AS lineNumber FROM voucher_lines vl JOIN accounts a ON a.code=vl.account_code WHERE vl.voucher_number=? AND lower(a.description) LIKE '%cash%' ORDER BY vl.line_number LIMIT 1")
    const assignLegacyMethod = db.prepare('UPDATE voucher_lines SET payment_method=?, cheque_number=? WHERE voucher_number=? AND line_number=?')
    for (const voucher of legacyJournalVouchers) {
      const lines = linesForVoucher.all(voucher.number)
      if (!lines.length) continue
      const linkedBank = voucher.paymentMethod === 'CHEQUE' && voucher.chequeNumber ? chequeBankAccount.get(voucher.chequeNumber)?.accountCode : ''
      const matchingBankLine = linkedBank ? lines.find((line) => line.accountCode === linkedBank) : null
      const target = matchingBankLine ?? (voucher.paymentMethod === 'CASH' ? cashAccountLine.get(voucher.number) : null) ?? lines[0]
      assignLegacyMethod.run(voucher.paymentMethod, voucher.paymentMethod === 'CHEQUE' ? voucher.chequeNumber : '', voucher.number, target.lineNumber)
    }
  }
  const legacyAccountCodes = {
    'SYS-ASSET': '1',
    'SYS-LIAB': '2',
    'SYS-REV': '3',
    'SYS-PUR': '4',
    'SYS-SALES': '5',
    'SYS-EXP': '6',
  }
  const migrateLegacyAccountCodes = db.transaction(() => {
    db.pragma('foreign_keys = OFF')
    for (const [oldCode, newCode] of Object.entries(legacyAccountCodes)) {
      const oldAccount = db.prepare('SELECT * FROM accounts WHERE code=?').get(oldCode)
      if (!oldAccount) continue
      if (!db.prepare('SELECT 1 FROM accounts WHERE code=?').get(newCode)) {
        db.prepare(`INSERT INTO accounts(code, description, parent_code, opening_balance, opening_balance_side, account_type, phone_no, ntn_number, mobile_no, gst_no, address, party_type, cash_bank)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
          newCode, oldAccount.description, oldAccount.parent_code, oldAccount.opening_balance, oldAccount.opening_balance_side,
          oldAccount.account_type, oldAccount.phone_no, oldAccount.ntn_number, oldAccount.mobile_no, oldAccount.gst_no,
          oldAccount.address, oldAccount.party_type, oldAccount.cash_bank,
        )
      }
      db.prepare('UPDATE accounts SET parent_code=? WHERE parent_code=?').run(newCode, oldCode)
      db.prepare('UPDATE challans SET party=? WHERE party=?').run(newCode, oldCode)
      db.prepare('UPDATE banks SET ledger_account_code=? WHERE ledger_account_code=?').run(newCode, oldCode)
      db.prepare('UPDATE cheques SET party=? WHERE party=?').run(newCode, oldCode)
      db.prepare('UPDATE cheques SET bank_account_code=? WHERE bank_account_code=?').run(newCode, oldCode)
      db.prepare('UPDATE voucher_lines SET account_code=? WHERE account_code=?').run(newCode, oldCode)
      db.prepare('DELETE FROM accounts WHERE code=?').run(oldCode)
    }
    db.pragma('foreign_keys = ON')
  })
  migrateLegacyAccountCodes()
  db.exec(`INSERT OR IGNORE INTO accounts(code, description) VALUES
    ('1', 'Assets'), ('2', 'Liabilities'), ('3', 'Revenue'),
    ('4', 'Purchase Goods'), ('5', 'Sales'), ('6', 'Expenses')`)
  const itemColumns = db.prepare('PRAGMA table_info(items)').all().map((column) => column.name)
  if (!itemColumns.includes('item_rate')) {
    db.exec('ALTER TABLE items ADD COLUMN item_rate NUMERIC NOT NULL DEFAULT 0')
    db.exec('UPDATE items SET item_rate=sale_rate')
  }
  const categoryColumns = db.prepare('PRAGMA table_info(item_categories)').all().map((column) => column.name)
  if (!categoryColumns.includes('description')) db.exec("ALTER TABLE item_categories ADD COLUMN description TEXT NOT NULL DEFAULT ''")
  if (!itemColumns.includes('brand')) db.exec("ALTER TABLE items ADD COLUMN brand TEXT NOT NULL DEFAULT ''")
  if (!itemColumns.includes('category')) db.exec("ALTER TABLE items ADD COLUMN category TEXT NOT NULL DEFAULT ''")
  db.exec(`INSERT OR IGNORE INTO item_brands(name) SELECT DISTINCT trim(brand) FROM items WHERE trim(brand)<>'';
    INSERT OR IGNORE INTO item_categories(name) SELECT DISTINCT trim(category) FROM items WHERE trim(category)<>'';`)
  db.exec(`INSERT OR IGNORE INTO item_brand_assignments(item_code, brand)
      SELECT code, trim(brand) FROM items WHERE trim(brand)<>'';
    INSERT OR IGNORE INTO item_category_assignments(item_code, category)
      SELECT code, trim(category) FROM items WHERE trim(category)<>'';`)
  const challanLineColumns = db.prepare('PRAGMA table_info(challan_lines)').all().map((column) => column.name)
  if (!challanLineColumns.includes('item_label')) {
    db.pragma('foreign_keys = OFF')
    db.transaction(() => {
      db.exec('ALTER TABLE challan_lines RENAME TO challan_lines_legacy')
      db.exec(`CREATE TABLE challan_lines (
        challan_number TEXT NOT NULL, line_number INTEGER NOT NULL, item_code TEXT, item_label TEXT,
        quantity NUMERIC NOT NULL, rate NUMERIC NOT NULL, amount NUMERIC NOT NULL,
        purchase_rate NUMERIC NOT NULL DEFAULT 0, purchase_rate_percent NUMERIC NOT NULL DEFAULT 0,
        sale_rate NUMERIC NOT NULL DEFAULT 0, sale_rate_percent NUMERIC NOT NULL DEFAULT 0,
        PRIMARY KEY (challan_number, line_number), CHECK (item_code IS NOT NULL OR item_label IS NOT NULL),
        FOREIGN KEY (challan_number) REFERENCES challans(number), FOREIGN KEY (item_code) REFERENCES items(code)
      )`)
      db.exec('INSERT INTO challan_lines(challan_number, line_number, item_code, quantity, rate, amount) SELECT challan_number, line_number, item_code, quantity, rate, amount FROM challan_lines_legacy')
      db.exec('DROP TABLE challan_lines_legacy')
    })()
    db.pragma('foreign_keys = ON')
  }
  const currentChallanLineColumns = db.prepare('PRAGMA table_info(challan_lines)').all().map((column) => column.name)
  const challanColumns = db.prepare('PRAGMA table_info(challans)').all().map((column) => column.name)
  if (!challanColumns.includes('description')) db.exec("ALTER TABLE challans ADD COLUMN description TEXT NOT NULL DEFAULT ''")
  if (!challanColumns.includes('add_on')) db.exec('ALTER TABLE challans ADD COLUMN add_on NUMERIC NOT NULL DEFAULT 0')
  if (!challanColumns.includes('reduction')) db.exec('ALTER TABLE challans ADD COLUMN reduction NUMERIC NOT NULL DEFAULT 0')
  if (!challanColumns.includes('due_date')) db.exec("ALTER TABLE challans ADD COLUMN due_date TEXT NOT NULL DEFAULT ''")
  if (!challanColumns.includes('payment_status')) db.exec("ALTER TABLE challans ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'UNPAID'")
  if (!challanColumns.includes('voucher_number')) db.exec("ALTER TABLE challans ADD COLUMN voucher_number TEXT NOT NULL DEFAULT ''")
  db.exec("UPDATE challans SET due_date=date(date,'+30 days') WHERE due_date IS NULL OR trim(due_date)=''")
  db.exec("CREATE TABLE IF NOT EXISTS payment_allocations (voucher_number TEXT NOT NULL, challan_number TEXT NOT NULL, allocated_amount NUMERIC NOT NULL DEFAULT 0, reversed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '', PRIMARY KEY (voucher_number, challan_number))")
  if (!currentChallanLineColumns.includes('discount_percent')) db.exec('ALTER TABLE challan_lines ADD COLUMN discount_percent NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('discount_amount')) db.exec('ALTER TABLE challan_lines ADD COLUMN discount_amount NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('brand')) db.exec("ALTER TABLE challan_lines ADD COLUMN brand TEXT NOT NULL DEFAULT ''")
  if (!currentChallanLineColumns.includes('category')) db.exec("ALTER TABLE challan_lines ADD COLUMN category TEXT NOT NULL DEFAULT ''")
  if (!currentChallanLineColumns.includes('purchase_rate')) db.exec('ALTER TABLE challan_lines ADD COLUMN purchase_rate NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('purchase_rate_percent')) db.exec('ALTER TABLE challan_lines ADD COLUMN purchase_rate_percent NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('sale_rate')) db.exec('ALTER TABLE challan_lines ADD COLUMN sale_rate NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('sale_rate_percent')) db.exec('ALTER TABLE challan_lines ADD COLUMN sale_rate_percent NUMERIC NOT NULL DEFAULT 0')
  if (!currentChallanLineColumns.includes('unit')) db.exec("ALTER TABLE challan_lines ADD COLUMN unit TEXT NOT NULL DEFAULT ''")
  db.exec(`UPDATE challan_lines SET purchase_rate=COALESCE((SELECT purchase_rate FROM items WHERE items.code=challan_lines.item_code), rate) WHERE purchase_rate=0;
    UPDATE challan_lines SET purchase_rate_percent=CASE WHEN rate>0 THEN purchase_rate*100.0/rate ELSE 0 END WHERE purchase_rate_percent=0;
    UPDATE challan_lines SET sale_rate=COALESCE((SELECT sale_rate FROM items WHERE items.code=challan_lines.item_code), rate) WHERE sale_rate=0;
    UPDATE challan_lines SET sale_rate_percent=CASE WHEN rate>0 THEN sale_rate*100.0/rate ELSE 0 END WHERE sale_rate_percent=0;`)
  db.exec(`INSERT OR IGNORE INTO locations(name) SELECT DISTINCT trim(location) FROM stock_movements WHERE trim(location)<>'';
    INSERT OR IGNORE INTO locations(name) SELECT DISTINCT trim(location) FROM challans WHERE trim(location)<>'';
    INSERT OR IGNORE INTO locations(name) SELECT DISTINCT trim(from_location) FROM stock_transfers WHERE trim(from_location)<>'';
    INSERT OR IGNORE INTO locations(name) SELECT DISTINCT trim(to_location) FROM stock_transfers WHERE trim(to_location)<>'';`)

  const snapshotEntities = [
    ['accounts', ['code']], ['items', ['code']], ['vouchers', ['number']],
    ['voucher_lines', ['voucher_number', 'line_number']], ['challans', ['number']],
    ['challan_lines', ['challan_number', 'line_number']], ['cheques', ['number']],
    ['stock_movements', ['id']], ['stock_transfers', ['transfer_id']],
  ]
  for (const [table, keyColumns] of snapshotEntities) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name)
    const jsonObject = (prefix) => `json_object(${columns.map((column) => `'${column.replaceAll("'", "''")}', ${prefix}."${column}"`).join(', ')})`
    const idExpression = (prefix) => keyColumns.map((column) => `${prefix}."${column}"`).join(" || ':' || ")
    for (const operation of ['update', 'delete']) db.exec(`DROP TRIGGER IF EXISTS audit_snapshot_${table}_${operation}`)
    db.exec(`CREATE TRIGGER audit_snapshot_${table}_update AFTER UPDATE ON "${table}" BEGIN
      INSERT INTO audit_snapshots(event_time, username, entity_type, entity_id, action, before_json, after_json)
      VALUES (strftime('%Y-%m-%dT%H:%M:%fZ','now'), audit_actor(), '${table}', CAST(${idExpression('NEW')} AS TEXT),
        'UPDATE', ${jsonObject('OLD')}, ${jsonObject('NEW')});
    END`)
    db.exec(`CREATE TRIGGER audit_snapshot_${table}_delete AFTER DELETE ON "${table}" BEGIN
      INSERT INTO audit_snapshots(event_time, username, entity_type, entity_id, action, before_json, after_json)
      VALUES (strftime('%Y-%m-%dT%H:%M:%fZ','now'), audit_actor(), '${table}', CAST(${idExpression('OLD')} AS TEXT),
        'DELETE', ${jsonObject('OLD')}, NULL);
    END`)
  }
  const version = db.pragma('user_version', { simple: true })
  if (version > DATABASE_SCHEMA_VERSION) throw new Error('This database was created by a newer TradeLedger Office version')
  db.pragma(`user_version = ${DATABASE_SCHEMA_VERSION}`)
}

function validateDatabaseFile(filePath) {
  const candidate = new Database(filePath, { readonly: true, fileMustExist: true })
  try {
    const version = candidate.pragma('user_version', { simple: true })
    if (version !== DATABASE_SCHEMA_VERSION) throw new Error(`Unsupported database schema version ${version}; expected ${DATABASE_SCHEMA_VERSION}`)
    const integrity = candidate.pragma('integrity_check').map((row) => row.integrity_check)
    if (integrity.length !== 1 || integrity[0] !== 'ok') throw new Error('The selected database failed SQLite integrity verification')
    const foreignKeyViolations = candidate.pragma('foreign_key_check')
    if (foreignKeyViolations.length) throw new Error('The selected database contains foreign-key violations')
    const tables = new Set(candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name))
    for (const table of ['accounts', 'items', 'challans', 'challan_lines', 'vouchers', 'voucher_lines', 'stock_movements']) {
      if (!tables.has(table)) throw new Error(`The selected database is missing required table: ${table}`)
    }
    return { version, integrity, foreignKeyViolations }
  } finally {
    candidate.close()
  }
}

function replaceDatabaseFileAtomically(activePath, candidatePath, afterReplace = () => {}) {
  const active = path.resolve(activePath)
  const candidate = path.resolve(candidatePath)
  if (active === candidate) throw new Error('Choose a separate SQLite database file to restore')
  validateDatabaseFile(candidate)
  const token = crypto.randomUUID()
  const staged = `${active}.restore-${token}`
  const previous = `${active}.previous-${token}`
  let preservePrevious = false
  fs.copyFileSync(candidate, staged, fs.constants.COPYFILE_EXCL)
  validateDatabaseFile(staged)
  fs.copyFileSync(active, previous, fs.constants.COPYFILE_EXCL)
  try {
    fs.renameSync(staged, active)
    afterReplace()
    validateDatabaseFile(active)
    fs.rmSync(previous, { force: true })
    return { schemaVersion: DATABASE_SCHEMA_VERSION }
  } catch (error) {
    const rollbackStage = `${active}.rollback-${token}`
    try {
      fs.copyFileSync(previous, rollbackStage, fs.constants.COPYFILE_EXCL)
      fs.renameSync(rollbackStage, active)
    } catch (rollbackError) {
      preservePrevious = true
      throw new Error(`Restore failed and automatic rollback could not complete; recovery copy remains at ${previous}: ${rollbackError.message}`, { cause: error })
    } finally {
      fs.rmSync(rollbackStage, { force: true })
    }
    throw error
  } finally {
    fs.rmSync(staged, { force: true })
    if (!preservePrevious) fs.rmSync(previous, { force: true })
  }
}

function createOfficeStore(db, setSqlAuditActor) {
  const findAccount = db.prepare(`SELECT code, description, parent_code AS parentCode,
    opening_balance AS openingBalance, opening_balance_side AS openingBalanceSide,
    phone_no AS phoneNo, ntn_number AS ntnNumber, mobile_no AS mobileNo,
    gst_no AS gstNo, address, bank_name AS bankName, bank_branch AS bankBranch,
    system_managed AS systemManaged FROM accounts WHERE code = ?`)
  const audit = db.prepare('INSERT INTO audit_events(event_time, username, action, details) VALUES (?, ?, ?, ?)')
  const now = () => new Date().toISOString()
  let currentUser = 'system'
  const recordAudit = (action, details) => audit.run(now(), currentUser, action, details)
  const snapshotInsert = db.prepare(`INSERT INTO audit_snapshots
    (event_time, username, entity_type, entity_id, action, before_json, after_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
  const recordSnapshot = (entityType, entityId, action, beforeValue, afterValue) =>
    snapshotInsert.run(now(), currentUser, entityType, String(entityId), action,
      beforeValue == null ? null : JSON.stringify(beforeValue),
      afterValue == null ? null : JSON.stringify(afterValue))
  const listAuditSnapshots = () => db.prepare(`SELECT id, event_time AS eventTime, username,
    entity_type AS entityType, entity_id AS entityId, action, before_json AS beforeJson,
    after_json AS afterJson FROM audit_snapshots ORDER BY id`).all().map((row) => ({
      ...row,
      before: row.beforeJson == null ? null : JSON.parse(row.beforeJson),
      after: row.afterJson == null ? null : JSON.parse(row.afterJson),
    }))
  const knownLocation = (value, label = 'Location') => {
    const name = required(value, label)
    if (!db.prepare('SELECT 1 FROM locations WHERE name=?').get(name)) throw new Error(`Select a saved location from Locations: ${name}`)
    return name
  }

  function mergeConcurrentFields(current, baseline, proposed, fields, entity) {
    if (!current) throw new Error(`This ${entity} was deleted by another user. Refresh the list before saving.`)
    if (!baseline) return proposed
    const merged = { ...proposed }
    const conflicts = []
    for (const [key, kind = 'text'] of fields) {
      const normalize = (value) => kind === 'number' ? Number(value ?? 0)
        : kind === 'nullable' ? (value || null)
        : kind === 'lines' ? JSON.stringify((value || []).map((line) => [line.itemCode || line.accountCode || line.itemLabel || '', Number(line.quantity ?? line.debit ?? 0), Number(line.credit ?? 0), Number(line.rate ?? 0), Number(line.purchaseRate ?? 0), Number(line.additionalRatePercent ?? 0), Number(line.saleRate ?? 0), Number(line.amount ?? 0), Number(line.discountPercent ?? 0), Number(line.discountAmount ?? 0), line.brand ?? '', line.category ?? '', line.paymentMethod ?? '', line.chequeNumber ?? '']))
            : (value ?? '')
      const same = (left, right) => normalize(left) === normalize(right)
      const original = baseline[key]
      const latest = current[key]
      const submitted = proposed[key]
      const changedHere = !same(submitted, original)
      const changedThere = !same(latest, original)
      if (changedHere && changedThere && !same(submitted, latest)) conflicts.push(key)
      else if (!changedHere && changedThere) merged[key] = latest
    }
    if (conflicts.length) {
      throw new Error(`This ${entity} has newer changes from another user (${conflicts.join(', ')}). Reopen it and apply your changes again.`)
    }
    return merged
  }

  function listUsers() {
    return db.prepare('SELECT username, permissions, mac_address AS macAddress, is_admin AS isAdministrator FROM users ORDER BY username').all().map((row) => ({
      username: row.username,
      macAddress: row.macAddress,
      permissions: normalizePermissions(row.permissions ? row.permissions.split('\u001f').filter(Boolean) : []),
      isAdministrator: Boolean(row.isAdministrator),
    }))
  }

  function getUserSession(username) {
    const user = db.prepare('SELECT username, permissions, is_admin AS isAdministrator FROM users WHERE username=?').get(String(username || '').trim())
    if (!user) return null
    return {
      username: user.username,
      permissions: normalizePermissions(user.permissions ? user.permissions.split('\u001f').filter(Boolean) : []),
      isAdministrator: Boolean(user.isAdministrator),
    }
  }

  function requireAdministrator() {
    const actor = listUsers().find((user) => user.username === currentUser)
    if (!actor?.isAdministrator && !actor?.permissions.includes('User Rights')) throw new Error('Only an administrator can manage user accounts')
  }

  function listPermissionPresets() {
    return db.prepare('SELECT name, description, permissions FROM user_permission_presets ORDER BY name').all().map((row) => ({ name: row.name, description: row.description, permissions: normalizePermissions(row.permissions ? row.permissions.split('\u001f').filter(Boolean) : []) }))
  }

  function savePermissionPreset(input) {
    requireAdministrator()
    const name = required(input.name, 'Preset name').trim()
    const originalName = String(input.originalName || '').trim()
    const description = String(input.description || '').trim()
    const permissions = normalizePermissions((input.permissions || []).map(String)).filter((permission) => !['User Rights', 'Company Profile', 'Database Tools'].includes(permission))
    if (name.length > 60) throw new Error('Preset name must be 60 characters or fewer')
    if (description.length > 180) throw new Error('Preset description must be 180 characters or fewer')
    if (!permissions.some((permission) => !['Overview', 'Manual'].includes(permission))) throw new Error('Choose at least one page for this preset')
    if (originalName && originalName !== name && db.prepare('SELECT 1 FROM user_permission_presets WHERE name=?').get(name)) throw new Error('A preset with that name already exists')
    db.transaction(() => {
      if (originalName && originalName !== name) db.prepare('DELETE FROM user_permission_presets WHERE name=?').run(originalName)
      db.prepare('INSERT INTO user_permission_presets(name, description, permissions) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET description=excluded.description, permissions=excluded.permissions').run(name, description, permissions.join('\u001f'))
    })()
    recordAudit('PERMISSION_PRESET_SAVE', originalName && originalName !== name ? `${originalName} → ${name}` : name)
    return listPermissionPresets()
  }

  function deletePermissionPreset(name) {
    requireAdministrator()
    const result = db.prepare('DELETE FROM user_permission_presets WHERE name=?').run(String(name || '').trim())
    if (!result.changes) throw new Error('Permission preset does not exist')
    recordAudit('PERMISSION_PRESET_DELETE', String(name).trim())
    return listPermissionPresets()
  }

  function saveUser(input) {
    requireAdministrator()
    const username = required(input.username, 'User name')
    if (username.length > 80) throw new Error('User name must be 80 characters or fewer')
    const macAddress = normalizeMacAddress(input.macAddress)
    const existing = db.prepare('SELECT password_hash, permissions FROM users WHERE username=?').get(username)
    const password = String(input.password || '')
    if (!existing && password.length < 8) throw new Error('New user passwords must be at least 8 characters')
    if (password && password.length < 8) throw new Error('Passwords must be at least 8 characters')
    const requestedPermissions = (input.permissions || []).map(String).filter((permission) => !['Company Profile', 'Database Tools'].includes(permission))
    const permissions = normalizePermissions(requestedPermissions)
    if (permissions.length <= 2) throw new Error('Select at least one page permission')
    if (existing?.permissions?.split('\u001f').includes('User Rights') && !permissions.includes('User Rights')) {
      const anotherRightsHolder = db.prepare('SELECT permissions FROM users WHERE username<>?').all(username)
        .some((user) => user.permissions.split('\u001f').includes('User Rights'))
      if (!anotherRightsHolder) throw new Error('At least one user must retain User Rights')
    }
    const hash = password ? hashPassword(password) : existing?.password_hash
    db.prepare('INSERT INTO users(username, password_hash, permissions, mac_address) VALUES (?, ?, ?, ?) ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash, permissions=excluded.permissions, mac_address=excluded.mac_address')
      .run(username, hash, permissions.join('\u001f'), macAddress)
    recordAudit(existing ? 'USER_UPDATE' : 'USER_SAVE', username)
    return listUsers().find((user) => user.username === username)
  }

  function deleteUser(username) {
    if (username === currentUser) throw new Error('You cannot delete the signed-in user')
    requireAdministrator()
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count
    if (userCount <= 1) throw new Error('The last user account cannot be deleted')
    const target = listUsers().find((user) => user.username === username)
    if (target?.isAdministrator) {
      const anotherAdministrator = db.prepare('SELECT 1 FROM users WHERE username<>? AND is_admin=1 LIMIT 1').get(username)
      if (!anotherAdministrator) throw new Error('At least one administrator account must remain')
    }
    const result = db.prepare('DELETE FROM users WHERE username=?').run(username)
    if (!result.changes) throw new Error('User does not exist')
    recordAudit('USER_DELETE', username)
    db.prepare("UPDATE authorized_devices SET revoked_at=? WHERE username=? AND revoked_at=''").run(now(), username)
  }

  function listDevices() {
    return db.prepare('SELECT device_id AS deviceId, username, name, certificate_fingerprint AS fingerprint, created_at AS createdAt, revoked_at AS revokedAt FROM authorized_devices ORDER BY created_at DESC').all()
  }

  function registerDevice(input) {
    requireAdministrator()
    const username = required(input.username, 'User name')
    if (!db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw new Error('Select a saved user for this device')
    const deviceId = required(input.deviceId, 'Device ID')
    const fingerprint = required(input.fingerprint, 'Device certificate fingerprint')
    const name = required(input.name, 'Device name')
    db.prepare('INSERT INTO authorized_devices(device_id, username, name, certificate_fingerprint, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(deviceId, username, name, fingerprint, now())
    recordAudit('DEVICE_ENROLL', `${name} · ${username}`)
    return listDevices().find((device) => device.deviceId === deviceId)
  }

  function getActiveDevice(fingerprint) {
    return db.prepare("SELECT device_id AS deviceId, username, name, certificate_fingerprint AS fingerprint FROM authorized_devices WHERE certificate_fingerprint=? AND revoked_at=''").get(String(fingerprint || '')) || null
  }

  function revokeDevice(deviceId) {
    requireAdministrator()
    const device = db.prepare("SELECT name, username FROM authorized_devices WHERE device_id=? AND revoked_at=''").get(String(deviceId || ''))
    if (!device) throw new Error('Device is already revoked or does not exist')
    db.prepare('UPDATE authorized_devices SET revoked_at=? WHERE device_id=?').run(now(), deviceId)
    recordAudit('DEVICE_REVOKE', `${device.name} · ${device.username}`)
  }

  function authenticate(username, password, macAddress = '') {
    const user = db.prepare('SELECT username, password_hash, permissions, mac_address AS macAddress, is_admin AS isAdministrator FROM users WHERE username=?').get(String(username).trim())
    if (!user || !verifyPassword(String(password), user.password_hash)) throw new Error('User name or password is incorrect')
    if (user.macAddress && normalizeMacAddress(macAddress) !== user.macAddress) {
      throw new Error('This account can only sign in from its registered MAC address on the office LAN')
    }
    if (passwordNeedsRehash(user.password_hash)) {
      db.prepare('UPDATE users SET password_hash=? WHERE username=?').run(hashPassword(String(password)), user.username)
    }
    currentUser = user.username
    setSqlAuditActor(currentUser)
    recordAudit('LOGIN', user.username)
    return { username: user.username, permissions: normalizePermissions(user.permissions ? user.permissions.split('\u001f').filter(Boolean) : []), isAdministrator: Boolean(user.isAdministrator) }
  }

  function createFirstUser(input) {
    if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new Error('A user account already exists')
    const username = required(input.username, 'User name')
    const password = String(input.password || '')
    if (password.length < 8) throw new Error('Password must be at least 8 characters')
    const permissions = ['Overview', 'Company Profile', 'Chart of Accounts', 'Items', 'Categories', 'Locations', 'Item Opening Balances', 'Transfer', 'Cheque Register', 'Purchase Challans', 'Sale Challans', 'Journal Voucher', 'Payment / Receipt', 'Reports', 'User Rights', 'Audit Log', 'Database Tools', 'Manual']
    db.prepare('INSERT INTO users(username, password_hash, permissions, is_admin) VALUES (?, ?, ?, 1)').run(username, hashPassword(password), permissions.join('\u001f'))
    currentUser = username
    setSqlAuditActor(currentUser)
    recordAudit('INITIAL_ADMIN_CREATED', username)
    return { username, permissions: normalizePermissions(permissions), isAdministrator: true }
  }

  function setCurrentUser(username, recordLogout = true) {
    currentUser = username || 'system'
    setSqlAuditActor(currentUser)
    if (username && recordLogout) recordAudit('LOGOUT', username)
  }

  function setAuditActor(username) {
    currentUser = username || 'system'
    setSqlAuditActor(currentUser)
  }

  function auditEvents() {
    return db.prepare('SELECT event_time AS eventTime, username, action, details FROM audit_events ORDER BY id DESC LIMIT 1000').all()
  }

  function dataDependencies() {
    const quote = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`
    const dependencies = []
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name)
    for (const sourceTable of tables) {
      for (const key of db.prepare(`PRAGMA foreign_key_list(${quote(sourceTable)})`).all()) {
        const sourceField = key.from
        const targetTable = key.table
        const targetField = key.to || 'rowid'
        const count = db.prepare(`SELECT COUNT(*) AS count FROM ${quote(sourceTable)} s JOIN ${quote(targetTable)} t ON s.${quote(sourceField)}=t.${quote(targetField)}`).get().count
        const onDelete = String(key.on_delete || 'NO ACTION').toUpperCase()
        const onUpdate = String(key.on_update || 'NO ACTION').toUpperCase()
        const deleteEffect = onDelete === 'CASCADE' ? 'deleting the target also deletes dependent rows' : onDelete === 'SET NULL' ? 'deleting the target clears the dependent field' : onDelete === 'SET DEFAULT' ? 'deleting the target resets the dependent field' : 'deleting the target is blocked while dependent rows exist'
        const updateEffect = onUpdate === 'CASCADE' ? 'target key changes propagate to dependents' : onUpdate === 'SET NULL' ? 'target key changes clear the dependent field' : onUpdate === 'SET DEFAULT' ? 'target key changes reset the dependent field' : 'target key changes are blocked while dependent rows exist'
        dependencies.push({ sourceTable, sourceField, targetTable, targetField, kind: 'Enforced reference', behavior: `On delete: ${deleteEffect}. On update: ${updateEffect}.`, count, resolvedCount: count })
      }
    }
    const softReferences = [
      ['challans', 'party', 'accounts', 'code', 'Live reference', 'Reports resolve the party name from the current account record.'],
      ['challans', 'location', 'locations', 'name', 'Live reference', 'Location name is stored on the challan; renaming a location updates matching challans.'],
      ['banks', 'ledger_account_code', 'accounts', 'code', 'Live reference', 'Bank ledger details resolve from the current account record.'],
      ['cheques', 'party', 'accounts', 'code', 'Live reference', 'Party code points to the current account record.'],
      ['cheques', 'bank_account_code', 'accounts', 'code', 'Live reference', 'Bank ledger details resolve from the current account record.'],
      ['voucher_lines', 'cheque_number', 'cheques', 'number', 'Live reference', 'Cheque status and details are resolved from the current cheque record.'],
      ['item_brand_assignments', 'brand', 'item_brands', 'name', 'Lookup relationship', 'Deleting the lookup value leaves item assignments unchanged.'],
      ['item_category_assignments', 'category', 'item_categories', 'name', 'Lookup relationship', 'Deleting a category is blocked while item assignments exist.'],
      ['challan_lines', 'brand', 'item_brands', 'name', 'Saved snapshot', 'Historical line brand is stored on the line and does not follow lookup changes.'],
      ['challan_lines', 'category', 'item_categories', 'name', 'Saved snapshot', 'Historical line category is stored on the line and does not follow lookup changes.'],
      ['stock_movements', 'location', 'locations', 'name', 'Stored value', 'Movement location text is stored with the movement.'],
      ['stock_transfers', 'from_location', 'locations', 'name', 'Stored value', 'Transfer endpoints are stored on the transfer record.'],
      ['stock_transfers', 'to_location', 'locations', 'name', 'Stored value', 'Transfer endpoints are stored on the transfer record.'],
    ]
    for (const [sourceTable, sourceField, targetTable, targetField, kind, behavior] of softReferences) {
      const count = db.prepare(`SELECT COUNT(*) AS count FROM ${quote(sourceTable)} s WHERE s.${quote(sourceField)} IS NOT NULL AND CAST(s.${quote(sourceField)} AS TEXT)<>''`).get().count
      const resolvedCount = db.prepare(`SELECT COUNT(*) AS count FROM ${quote(sourceTable)} s JOIN ${quote(targetTable)} t ON s.${quote(sourceField)}=t.${quote(targetField)} WHERE s.${quote(sourceField)} IS NOT NULL AND CAST(s.${quote(sourceField)} AS TEXT)<>''`).get().count
      dependencies.push({ sourceTable, sourceField, targetTable, targetField, kind, behavior, count, resolvedCount })
    }
    return dependencies.sort((a, b) => a.sourceTable.localeCompare(b.sourceTable) || a.sourceField.localeCompare(b.sourceField))
  }

  async function backupTo(target) {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    await db.backup(target)
    recordAudit('DATABASE_BACKUP', path.basename(target))
    return { fileName: path.basename(target), bytes: fs.statSync(target).size }
  }

  function exportData() {
    recordAudit('DATABASE_EXPORT', 'Business data JSON export')
    const tables = ['company_profile', 'accounts', 'items', 'item_brands', 'item_categories', 'locations', 'banks', 'cheques', 'cheque_status_history', 'challans', 'challan_lines', 'vouchers', 'voucher_lines', 'stock_movements', 'stock_transfers', 'audit_events']
    const data = Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM ${table}`).all()]))
    return { format: 'purchase-sale-office-data', version: 1, exportedAt: now(), data }
  }

  function verifyDatabase() {
    const integrity = db.pragma('integrity_check').map((row) => row.integrity_check)
    const foreignKeyViolations = db.pragma('foreign_key_check')
    const opening = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN opening_balance_side='DEBIT' THEN opening_balance ELSE 0 END), 0) AS debits,
      COALESCE(SUM(CASE WHEN opening_balance_side='CREDIT' THEN opening_balance ELSE 0 END), 0) AS credits
      FROM accounts`).get()
    const openingBalanceCheck = { debits: opening.debits, credits: opening.credits, difference: opening.debits - opening.credits }
    const tableNames = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name)
    const tableCounts = Object.fromEntries(tableNames.map((table) => [table, db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count]))
    const result = { ok: integrity.length === 1 && integrity[0] === 'ok' && foreignKeyViolations.length === 0, integrity, foreignKeyViolations, openingBalanceCheck, tableCounts, checkedAt: now() }
    recordAudit('DATABASE_VERIFY', result.ok ? 'Integrity and foreign keys passed' : 'Integrity or foreign-key errors found')
    return result
  }

  function recordDatabaseRestore(sourceName) {
    recordAudit('DATABASE_RESTORE', path.basename(String(sourceName || 'restored database')))
  }

  function getCompanyProfile() {
    return db.prepare('SELECT name, address, phone, fiscal_year AS fiscalYear, logo_path AS logoPath FROM company_profile WHERE id=1').get()
      || { name: '', address: '', phone: '', fiscalYear: '', logoPath: '' }
  }

  function hasCompanyProfile() {
    return Boolean(db.prepare("SELECT 1 FROM company_profile WHERE id=1 AND trim(name)<>''").get())
  }

  function hasAdminToolsPassword() {
    return Boolean(db.prepare('SELECT 1 FROM app_security WHERE id=1 AND admin_tools_password_hash<>\'\'').get())
  }

  function configureAdminToolsPassword(input) {
    requireAdministrator()
    const stored = db.prepare('SELECT admin_tools_password_hash AS hash FROM app_security WHERE id=1').get()?.hash || ''
    const currentPassword = String(input.currentPassword || '')
    const newPassword = String(input.newPassword || '')
    if (stored && !verifyPassword(currentPassword, stored)) throw new Error('Current admin-tools password is incorrect')
    if (newPassword.length < 12) throw new Error('Admin-tools password must be at least 12 characters')
    if (db.prepare('SELECT password_hash FROM users').all().some((user) => verifyPassword(newPassword, user.password_hash))) throw new Error('Choose an admin-tools password that is different from every user sign-in password')
    db.prepare('UPDATE app_security SET admin_tools_password_hash=? WHERE id=1').run(hashPassword(newPassword))
    recordAudit(stored ? 'ADMIN_TOOLS_PASSWORD_UPDATE' : 'ADMIN_TOOLS_PASSWORD_SET', 'Admin-only pages')
  }

  function verifyAdminToolsPassword(password) {
    const stored = db.prepare('SELECT admin_tools_password_hash FROM app_security WHERE id=1').get()?.admin_tools_password_hash || ''
    const input = String(password || '')
    const valid = Boolean(stored && verifyPassword(input, stored))
    if (valid && passwordNeedsRehash(stored)) db.prepare('UPDATE app_security SET admin_tools_password_hash=? WHERE id=1').run(hashPassword(input))
    return valid
  }

  function saveCompanyProfile(input) {
    const isUpdate = hasCompanyProfile()
    const profile = {
      name: required(input.name, 'Company name'), address: String(input.address || '').trim(),
      phone: String(input.phone || '').trim(), fiscalYear: String(input.fiscalYear || '').trim(),
      logoPath: String(input.logoPath || '').trim(),
    }
    db.prepare(`INSERT INTO company_profile(id, name, address, phone, fiscal_year, logo_path)
      VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,
      address=excluded.address, phone=excluded.phone, fiscal_year=excluded.fiscal_year,
      logo_path=excluded.logo_path`).run(profile.name, profile.address, profile.phone, profile.fiscalYear, profile.logoPath)
    recordAudit(isUpdate ? 'COMPANY_PROFILE_UPDATE' : 'COMPANY_PROFILE_SAVE', profile.name)
    return profile
  }

  const idDefinitions = {
    account: { table: 'accounts', column: 'code', prefix: 'ACC' },
    item: { table: 'items', column: 'code', prefix: 'ITM' },
    purchaseChallan: { table: 'challans', column: 'number', prefix: 'PUR', type: 'PURCHASE' },
    saleChallan: { table: 'challans', column: 'number', prefix: 'SAL', type: 'SALE' },
    cheque: { table: 'cheques', column: 'number', prefix: 'CHQ' },
    transfer: { table: 'stock_transfers', column: 'transfer_id', prefix: 'TRF' },
    voucher: { table: 'vouchers', column: 'number', prefix: 'VCH' },
  }
  function allocateOfficeId(entity) {
    const definition = idDefinitions[entity]
    if (!definition) throw new Error('Unknown ID type')
    const existing = db.prepare(`SELECT ${definition.column} AS value FROM ${definition.table} WHERE ${definition.column} LIKE ?`).all(`${definition.prefix}-%`)
    const maxExisting = existing.reduce((max, row) => {
      const match = String(row.value).match(new RegExp(`^${definition.prefix}-(\\d+)$`))
      return match ? Math.max(max, Number(match[1])) : max
    }, 0)
    const stored = db.prepare('SELECT last_number FROM id_sequences WHERE entity=?').get(entity)?.last_number ?? 0
    // Derive the next number from records that still exist. A stale sequence
    // counter can survive test-data deletion and otherwise leave large gaps.
    const next = Math.max(maxExisting, stored) + 1
    db.prepare('INSERT INTO id_sequences(entity, last_number) VALUES (?, ?) ON CONFLICT(entity) DO UPDATE SET last_number=excluded.last_number').run(entity, next)
    return `${definition.prefix}-${String(next).padStart(5, '0')}`
  }
  const nextOfficeId = db.transaction(allocateOfficeId)

  function listAccounts() {
    const accounts = db.prepare(`SELECT code, description, parent_code AS parentCode,
      opening_balance AS openingBalance, opening_balance_side AS openingBalanceSide,
      phone_no AS phoneNo, ntn_number AS ntnNumber, mobile_no AS mobileNo,
      gst_no AS gstNo, address, bank_name AS bankName, bank_branch AS bankBranch,
      system_managed AS systemManaged FROM accounts ORDER BY rowid`).all()
    const balances = new Map(accounts.map((account) => [account.code, (account.openingBalanceSide === 'CREDIT' ? -1 : 1) * account.openingBalance]))
    const apply = (code, amount) => { if (balances.has(code)) balances.set(code, balances.get(code) + amount) }
    for (const line of db.prepare('SELECT account_code AS code, debit, credit FROM voucher_lines').all()) apply(line.code, line.debit - line.credit)
    const purchase = db.prepare("SELECT code FROM accounts WHERE description LIKE '%purchase%' ORDER BY rowid LIMIT 1").get()?.code ?? 'Purchases'
    const sales = db.prepare("SELECT code FROM accounts WHERE description LIKE '%sales%' ORDER BY rowid LIMIT 1").get()?.code ?? 'Sales Revenue'
    for (const row of db.prepare(`SELECT c.type, c.party, c.total FROM challans c`).all()) {
      const partyCode = accounts.some((account) => account.code === row.party) ? row.party : ''
      if (row.type === 'PURCHASE') { apply(purchase, row.total); if (partyCode) apply(partyCode, -row.total) }
      if (row.type === 'SALE') { if (partyCode) apply(partyCode, row.total); apply(sales, -row.total) }
    }
    for (const cheque of db.prepare("SELECT party, bank_account_code AS accountCode, amount, direction FROM cheques WHERE status='CLEARED' AND direction IN ('PAYMENT','RECEIPT') AND cleared_date<>''").all()) {
      if (cheque.direction === 'PAYMENT') { apply(cheque.party, cheque.amount); apply(cheque.accountCode, -cheque.amount) }
      else { apply(cheque.accountCode, cheque.amount); apply(cheque.party, -cheque.amount) }
    }
    return accounts.map((account) => ({ ...account, closingBalance: balances.get(account.code) ?? 0 }))
  }

  function nextAccountCode(parentCode = '') {
    if (!parentCode) {
      const topRoots = db.prepare('SELECT code FROM accounts WHERE parent_code IS NULL').all()
        .map((row) => String(row.code))
        .filter((code) => /^\d+$/.test(code))
      const legacyRoots = topRoots.filter((code) => code.length === 4)
      if (!topRoots.some((code) => code.length === 1) && legacyRoots.length) {
        const next = Math.max(...legacyRoots.map((code) => Number(code))) + 1000
        if (String(next).length === 4) return String(next)
      }
    }
    if (/^\d{4}$/.test(parentCode)) {
      const parent = db.prepare('SELECT parent_code AS parentCode FROM accounts WHERE code=?').get(parentCode)
      const children = db.prepare('SELECT code FROM accounts WHERE parent_code=?').all(parentCode)
        .map((row) => String(row.code))
        .filter((code) => /^\d{4}$/.test(code))
      if (!parent?.parentCode) {
        if (children.length) {
          const next = Math.max(...children.map((code) => Number(code))) + 100
          if (String(next).length === 4) return String(next)
        }
        return String(Number(parentCode) + 100)
      }
      if (children.length) {
        const next = Math.max(...children.map((code) => Number(code))) + 1
        if (String(next).length === 4) return String(next)
      }
      return String(Number(parentCode) + 1)
    }
    const segmentLength = parentCode.length === 0
      ? 1
      : parentCode.length === 1
        ? 1
        : parentCode.length === 2
          ? 2
          : parentCode.length === 4 && parentCode.endsWith('00')
            ? 100
            : parentCode.length === 4
              ? 4
              : 2
    const suffixes = db.prepare(parentCode
      ? 'SELECT code FROM accounts WHERE parent_code=?'
      : 'SELECT code FROM accounts WHERE parent_code IS NULL')
      .all(...(parentCode ? [parentCode] : []))
      .map((row) => String(row.code))
      .filter((code) => /^\d+$/.test(code) && code.startsWith(parentCode))
      .map((code) => Number(code.slice(parentCode.length)))
      .filter((suffix) => Number.isFinite(suffix) && String(suffix).length <= segmentLength)
    const next = suffixes.length === 0 ? 1 : Math.max(...suffixes) + 1
    const suffix = String(next).padStart(segmentLength, '0')
    if (suffix.length > segmentLength || (parentCode.length === 0 && next > 9)) {
      throw new Error('No account codes remain at this level')
    }
    return `${parentCode}${suffix}`
  }

  function saveAccount(input) {
    const requestedCode = String(input.code || '').trim()
    const existsBeforeMerge = requestedCode ? findAccount.get(requestedCode) : null
    const proposed = {
      description: required(input.description, 'Description'),
      parentCode: input.parentCode ? String(input.parentCode).trim() : null,
      openingBalance: nonNegative(input.openingBalance ?? 0, 'Opening balance'),
      openingBalanceSide: String(input.openingBalanceSide || 'DEBIT').toUpperCase(),
      phoneNo: String(input.phoneNo || ''), ntnNumber: String(input.ntnNumber || ''), mobileNo: String(input.mobileNo || ''),
      gstNo: String(input.gstNo || ''), address: String(input.address || ''),
      bankName: String(input.bankName ?? existsBeforeMerge?.bankName ?? ''),
      bankBranch: String(input.bankBranch ?? existsBeforeMerge?.bankBranch ?? ''),
    }
    const merged = input.__baseline
      ? mergeConcurrentFields(existsBeforeMerge, input.__baseline, proposed, [['description'], ['parentCode', 'nullable'], ['openingBalance', 'number'], ['openingBalanceSide'], ['phoneNo'], ['ntnNumber'], ['mobileNo'], ['gstNo'], ['address'], ['bankName'], ['bankBranch']], 'account')
      : proposed
    const description = required(merged.description, 'Description')
    const parentCode = merged.parentCode ? String(merged.parentCode).trim() : null
    const code = requestedCode || nextAccountCode(parentCode || '')
    const exists = findAccount.get(code)
    if (!['DEBIT', 'CREDIT'].includes(merged.openingBalanceSide)) throw new Error('Opening balance side must be debit or credit')
    if (parentCode === code) throw new Error('An account cannot be its own parent')
    if (parentCode && !findAccount.get(parentCode)) throw new Error('Parent account does not exist')
    let ancestorCode = parentCode
    while (ancestorCode) {
      if (ancestorCode === code) throw new Error('An account cannot be placed beneath one of its descendants')
      ancestorCode = findAccount.get(ancestorCode)?.parentCode || null
    }
    const balance = nonNegative(merged.openingBalance, 'Opening balance')
    if (exists) {
      db.prepare('UPDATE accounts SET description=?, parent_code=?, opening_balance=?, opening_balance_side=?, phone_no=?, ntn_number=?, mobile_no=?, gst_no=?, address=?, bank_name=?, bank_branch=? WHERE code=?').run(description, parentCode, balance, merged.openingBalanceSide, merged.phoneNo, merged.ntnNumber, merged.mobileNo, merged.gstNo, merged.address, merged.bankName, merged.bankBranch, code)
      recordAudit('ACCOUNT_UPDATE', code)
    } else {
      db.prepare('INSERT INTO accounts(code, description, parent_code, opening_balance, opening_balance_side, phone_no, ntn_number, mobile_no, gst_no, address, bank_name, bank_branch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(code, description, parentCode, balance, merged.openingBalanceSide, merged.phoneNo, merged.ntnNumber, merged.mobileNo, merged.gstNo, merged.address, merged.bankName, merged.bankBranch)
      recordAudit('ACCOUNT_SAVE', code)
    }
    return findAccount.get(code)
  }

  function deleteAccount(code) {
    const child = db.prepare('SELECT 1 FROM accounts WHERE parent_code = ? LIMIT 1').get(code)
    if (child) throw new Error('Delete child accounts first')
    if (db.prepare('SELECT 1 FROM cheques WHERE party=? OR bank_account_code=? LIMIT 1').get(code, code)) {
      throw new Error('This account is assigned to a cheque and cannot be deleted')
    }
    const result = db.prepare('DELETE FROM accounts WHERE code = ?').run(code)
    if (!result.changes) throw new Error('Account does not exist')
    recordAudit('ACCOUNT_DELETE', code)
  }

  function listItems() {
    return db.prepare(`SELECT i.code, i.description, i.unit, i.item_rate AS itemRate, i.sale_rate AS saleRate,
      i.purchase_rate AS purchaseRate,
      COALESCE((SELECT json_group_array(brand) FROM (SELECT brand FROM item_brand_assignments a WHERE a.item_code=i.code ORDER BY brand COLLATE NOCASE)), '[]') AS brandsJson,
      COALESCE((SELECT json_group_array(category) FROM (SELECT category FROM item_category_assignments a WHERE a.item_code=i.code ORDER BY category COLLATE NOCASE)), '[]') AS categoriesJson,
      COALESCE((SELECT SUM(m.quantity) FROM stock_movements m WHERE m.item_code=i.code), 0) AS stockQuantity
      FROM items i ORDER BY i.code`).all().map(({ brandsJson, categoriesJson, ...item }) => ({ ...item, brands: JSON.parse(brandsJson), categories: JSON.parse(categoriesJson) }))
  }

  function listItemAttributes() {
    return {
      brands: db.prepare('SELECT name FROM item_brands ORDER BY name COLLATE NOCASE').all().map((row) => row.name),
      categories: db.prepare('SELECT name FROM item_categories ORDER BY name COLLATE NOCASE').all().map((row) => row.name),
      units: [...new Set([
        ...db.prepare('SELECT name FROM item_units ORDER BY name COLLATE NOCASE').all().map((row) => row.name),
        ...db.prepare('SELECT DISTINCT unit AS name FROM items WHERE trim(unit)<>\'\' ORDER BY unit COLLATE NOCASE').all().map((row) => row.name),
      ])],
    }
  }

  function listItemCategories() {
    return db.prepare('SELECT rowid AS id, name, description FROM item_categories ORDER BY name COLLATE NOCASE').all()
  }

  function saveItemCategory(input) {
    const name = required(input?.name, 'Category').trim()
    const description = String(input?.description || '').trim()
    const originalName = String(input?.originalName || '').trim()
    if (name.length > 100) throw new Error('Category names must be 100 characters or fewer')
    if (description.length > 500) throw new Error('Category descriptions must be 500 characters or fewer')
    if (originalName && originalName.toLowerCase() !== name.toLowerCase()) {
      if (!db.prepare('SELECT 1 FROM item_categories WHERE name=?').get(originalName)) throw new Error('Category does not exist')
      db.transaction(() => {
        db.prepare('INSERT OR IGNORE INTO item_categories(name, description) VALUES (?, ?)').run(name, description)
        db.prepare('UPDATE items SET category=? WHERE category=?').run(name, originalName)
        db.prepare('INSERT OR IGNORE INTO item_category_assignments(item_code, category) SELECT item_code, ? FROM item_category_assignments WHERE category=?').run(name, originalName)
        db.prepare('DELETE FROM item_category_assignments WHERE category=?').run(originalName)
        db.prepare('DELETE FROM item_categories WHERE name=?').run(originalName)
        db.prepare('UPDATE item_categories SET description=? WHERE name=?').run(description, name)
      })()
    } else {
      db.prepare('INSERT INTO item_categories(name, description) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET description=excluded.description').run(name, description)
    }
    recordAudit(originalName ? 'ITEM_CATEGORY_UPDATE' : 'ITEM_CATEGORY_SAVE', name)
    return listItemCategories()
  }

  function saveItemAttribute(input) {
    const kind = String(input?.kind || '').toLowerCase()
      const value = required(input?.value, kind === 'brand' ? 'Brand' : kind === 'unit' ? 'Unit' : 'Category').trim()
    if (value.length > 100) throw new Error('Brand, category, and unit names must be 100 characters or fewer')
    if (!['brand', 'category', 'unit'].includes(kind)) throw new Error('Choose a brand, category, or unit field')
    const table = kind === 'brand' ? 'item_brands' : kind === 'category' ? 'item_categories' : 'item_units'
    const result = db.prepare(`INSERT OR IGNORE INTO ${table}(name) VALUES (?)`).run(value)
    if (result.changes) recordAudit(kind === 'brand' ? 'ITEM_BRAND_SAVE' : kind === 'category' ? 'ITEM_CATEGORY_SAVE' : 'ITEM_UNIT_SAVE', value)
    return listItemAttributes()
  }

  function renameItemUnit(oldName, newName) {
    const oldValue = required(oldName, 'Unit').trim()
    const nextValue = required(newName, 'Unit').trim()
    if (oldValue.toLowerCase() === nextValue.toLowerCase()) return listItemAttributes()
    if (nextValue.length > 100) throw new Error('Unit names must be 100 characters or fewer')
    if (!db.prepare('SELECT 1 FROM item_units WHERE name=?').get(oldValue) &&
        !db.prepare('SELECT 1 FROM items WHERE unit=?').get(oldValue)) throw new Error('Unit does not exist')
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO item_units(name) VALUES (?)').run(nextValue)
      db.prepare('UPDATE items SET unit=? WHERE unit=?').run(nextValue, oldValue)
      db.prepare('DELETE FROM item_units WHERE name=?').run(oldValue)
    })()
    recordAudit('ITEM_UNIT_RENAME', `${oldValue} → ${nextValue}`)
    return listItemAttributes()
  }

  function deleteItemUnit(name) {
    const value = required(name, 'Unit').trim()
    if (db.prepare('SELECT 1 FROM items WHERE unit=?').get(value)) throw new Error('Change this unit on items before deleting it')
    const deleted = db.prepare('DELETE FROM item_units WHERE name=?').run(value).changes
    if (!deleted && !db.prepare('SELECT 1 FROM items WHERE unit=?').get(value)) throw new Error('Unit does not exist')
    recordAudit('ITEM_UNIT_DELETE', value)
    return listItemAttributes()
  }

  function itemBrandUsage(name) {
    const value = required(name, 'Brand').trim()
    return {
      items: db.prepare('SELECT COUNT(DISTINCT item_code) AS count FROM item_brand_assignments WHERE brand=?').get(value).count,
      challanLines: db.prepare('SELECT COUNT(*) AS count FROM challan_lines WHERE brand=?').get(value).count,
    }
  }

  function deleteItemBrand(name) {
    const value = required(name, 'Brand').trim()
    const usage = itemBrandUsage(value)
    const result = db.prepare('DELETE FROM item_brands WHERE name=?').run(value)
    if (!result.changes) throw new Error('Brand does not exist')
    recordAudit('ITEM_BRAND_DELETE', value)
    return { attributes: listItemAttributes(), usage }
  }

  function renameItemBrand(oldName, newName) {
    const oldValue = required(oldName, 'Brand').trim()
    const nextValue = required(newName, 'Brand').trim()
    if (oldValue.toLowerCase() === nextValue.toLowerCase()) return listItemAttributes()
    if (nextValue.length > 100) throw new Error('Brand names must be 100 characters or fewer')
    if (!db.prepare('SELECT 1 FROM item_brands WHERE name=?').get(oldValue)) throw new Error('Brand does not exist')
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO item_brands(name) VALUES (?)').run(nextValue)
      db.prepare('UPDATE items SET brand=? WHERE brand=?').run(nextValue, oldValue)
      db.prepare('INSERT OR IGNORE INTO item_brand_assignments(item_code, brand) SELECT item_code, ? FROM item_brand_assignments WHERE brand=?').run(nextValue, oldValue)
      db.prepare('DELETE FROM item_brand_assignments WHERE brand=?').run(oldValue)
      db.prepare('DELETE FROM item_brands WHERE name=?').run(oldValue)
    })()
    recordAudit('ITEM_BRAND_RENAME', `${oldValue} → ${nextValue}`)
    return listItemAttributes()
  }

  function renameItemCategory(oldName, newName) {
    const oldValue = required(oldName, 'Category').trim()
    const nextValue = required(newName, 'Category').trim()
    if (oldValue.toLowerCase() === nextValue.toLowerCase()) return listItemAttributes()
    if (nextValue.length > 100) throw new Error('Category names must be 100 characters or fewer')
    if (!db.prepare('SELECT 1 FROM item_categories WHERE name=?').get(oldValue)) throw new Error('Category does not exist')
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO item_categories(name) VALUES (?)').run(nextValue)
      db.prepare('UPDATE items SET category=? WHERE category=?').run(nextValue, oldValue)
      db.prepare('INSERT OR IGNORE INTO item_category_assignments(item_code, category) SELECT item_code, ? FROM item_category_assignments WHERE category=?').run(nextValue, oldValue)
      db.prepare('DELETE FROM item_category_assignments WHERE category=?').run(oldValue)
      db.prepare('DELETE FROM item_categories WHERE name=?').run(oldValue)
    })()
    recordAudit('ITEM_CATEGORY_RENAME', `${oldValue} → ${nextValue}`)
    return listItemAttributes()
  }

  function deleteItemCategory(name) {
    const value = required(name, 'Category').trim()
    if (db.prepare('SELECT 1 FROM item_category_assignments WHERE category=? LIMIT 1').get(value)) throw new Error('Remove this category from items before deleting it')
    const result = db.prepare('DELETE FROM item_categories WHERE name=?').run(value)
    if (!result.changes) throw new Error('Category does not exist')
    recordAudit('ITEM_CATEGORY_DELETE', value)
    return listItemAttributes()
  }

  function saveItem(input) {
    return db.transaction(() => {
      const item = {
        code: required(input.code, 'Item code'), description: required(input.description, 'Description'),
        unit: String(input.unit || 'Unit').trim(), itemRate: nonNegative(input.itemRate ?? input.saleRate ?? 0, 'Item rate'), saleRate: nonNegative(input.saleRate, 'Sale rate'),
        purchaseRate: nonNegative(input.purchaseRate, 'Purchase rate'),
        brands: [...new Set((Array.isArray(input.brands) ? input.brands : []).map((value) => required(value, 'Brand').trim()))],
        categories: [...new Set((Array.isArray(input.categories) ? input.categories : []).map((value) => required(value, 'Category').trim()))],
      }
      if (!item.unit) item.unit = 'Unit'
      const quantityToAdd = input.quantityToAdd == null || input.quantityToAdd === '' ? 0 : nonNegative(input.quantityToAdd, 'Quantity to add')
      const location = quantityToAdd > 0 ? knownLocation(input.location) : ''
      const exists = db.prepare('SELECT code, description, unit, item_rate AS itemRate, sale_rate AS saleRate, purchase_rate AS purchaseRate FROM items WHERE code = ?').get(item.code)
      const merged = input.__baseline
        ? mergeConcurrentFields(exists, input.__baseline, item, [['description'], ['unit'], ['itemRate', 'number'], ['saleRate', 'number'], ['purchaseRate', 'number']], 'item')
        : item
      if (exists) {
        db.prepare("UPDATE items SET description=?, unit=?, item_rate=?, sale_rate=?, purchase_rate=?, brand='', category='' WHERE code=?")
          .run(merged.description, merged.unit, merged.itemRate, merged.saleRate, merged.purchaseRate, item.code)
        recordAudit('ITEM_UPDATE', item.code)
      } else {
        db.prepare("INSERT INTO items(code, description, unit, item_rate, sale_rate, purchase_rate, brand, category) VALUES (?, ?, ?, ?, ?, ?, '', '')")
          .run(item.code, item.description, item.unit, item.itemRate, item.saleRate, item.purchaseRate)
        recordAudit('ITEM_SAVE', item.code)
      }
      for (const brand of item.brands) {
        db.prepare('INSERT OR IGNORE INTO item_brands(name) VALUES (?)').run(brand)
      }
      for (const category of item.categories) {
        db.prepare('INSERT OR IGNORE INTO item_categories(name) VALUES (?)').run(category)
      }
      db.prepare('DELETE FROM item_brand_assignments WHERE item_code=?').run(item.code)
      db.prepare('DELETE FROM item_category_assignments WHERE item_code=?').run(item.code)
      const addBrand = db.prepare('INSERT INTO item_brand_assignments(item_code, brand) VALUES (?, ?)')
      const addCategory = db.prepare('INSERT INTO item_category_assignments(item_code, category) VALUES (?, ?)')
      item.brands.forEach((brand) => addBrand.run(item.code, brand))
      item.categories.forEach((category) => addCategory.run(item.code, category))
      if (quantityToAdd > 0) {
        const amount = quantityToAdd * merged.purchaseRate
        db.prepare(`INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount)
          VALUES (?, 'OPENING', 'OPENING', ?, ?, ?, ?, ?)`).run(new Date().toISOString().slice(0, 10), item.code, location, quantityToAdd, merged.purchaseRate, amount)
        recordAudit('OPENING_BALANCE_SAVE', `${item.code} · ${location} · ${quantityToAdd}`)
      }
      return listItems().find((row) => row.code === item.code)
    })()
  }

  function deleteItem(code) {
    const references = [
      ['challan line', db.prepare('SELECT COUNT(*) AS count FROM challan_lines WHERE item_code=?').get(code).count],
      ['stock movement', db.prepare('SELECT COUNT(*) AS count FROM stock_movements WHERE item_code=?').get(code).count],
      ['stock transfer', db.prepare('SELECT COUNT(*) AS count FROM stock_transfers WHERE item_code=?').get(code).count],
    ].filter(([, count]) => count > 0)
    if (references.length) {
      const summary = references.map(([label, count]) => `${count} ${label}${count === 1 ? '' : 's'}`).join(', ')
      throw new Error(`Cannot delete item ${code}: it is still referenced by ${summary}. Remove or reassign those records first; linked transaction history must be cleared before the item can be deleted.`)
    }
    const result = db.prepare('DELETE FROM items WHERE code = ?').run(code)
    if (!result.changes) throw new Error('Item does not exist')
    recordAudit('ITEM_DELETE', code)
  }

  function listBanks() {
    return db.prepare('SELECT code, name, account_number AS accountNumber, opening_balance AS openingBalance, address, phone, ledger_account_code AS ledgerAccountCode FROM banks ORDER BY code').all()
  }

  function saveBank(input) {
    const bank = {
      code: required(input.code, 'Bank code'), name: required(input.name, 'Bank name'),
      accountNumber: String(input.accountNumber || ''), openingBalance: nonNegative(input.openingBalance ?? 0, 'Opening balance'),
      address: String(input.address || ''), phone: String(input.phone || ''), ledgerAccountCode: String(input.ledgerAccountCode || '').trim(),
    }
    const exists = db.prepare('SELECT code, name, account_number AS accountNumber, opening_balance AS openingBalance, address, phone, ledger_account_code AS ledgerAccountCode FROM banks WHERE code = ?').get(bank.code)
    const merged = input.__baseline
      ? mergeConcurrentFields(exists, input.__baseline, bank, [['name'], ['accountNumber'], ['openingBalance', 'number'], ['address'], ['phone'], ['ledgerAccountCode']], 'bank')
      : bank
    if (merged.ledgerAccountCode && !findAccount.get(merged.ledgerAccountCode)) throw new Error('Selected bank ledger account does not exist')
    const sql = exists
      ? 'UPDATE banks SET name=?, account_number=?, opening_balance=?, address=?, phone=?, ledger_account_code=? WHERE code=?'
      : 'INSERT INTO banks(code, name, account_number, opening_balance, address, phone, ledger_account_code) VALUES (?, ?, ?, ?, ?, ?, ?)'
    db.prepare(sql).run(...(exists
      ? [merged.name, merged.accountNumber, merged.openingBalance, merged.address, merged.phone, merged.ledgerAccountCode, bank.code]
      : [bank.code, merged.name, merged.accountNumber, merged.openingBalance, merged.address, merged.phone, merged.ledgerAccountCode]))
    recordAudit(exists ? 'BANK_UPDATE' : 'BANK_SAVE', bank.code)
    return bank
  }

  function deleteBank(code) {
    const result = db.prepare('DELETE FROM banks WHERE code = ?').run(code)
    if (!result.changes) throw new Error('Bank does not exist')
    recordAudit('BANK_DELETE', code)
  }

  function getDashboard(userPermissions) {
    const permissions = new Set(userPermissions || ['Chart of Accounts', 'Items', 'Purchase Challans', 'Sale Challans', 'Reports', 'Transfer', 'Item Opening Balances'])
    const canSeeAccounts = ['Chart of Accounts', 'Purchase Challans', 'Sale Challans', 'Journal Voucher', 'Payment / Receipt', 'Reports'].some((permission) => permissions.has(permission))
    const canSeeItems = ['Items', 'Purchase Challans', 'Sale Challans', 'Reports'].some((permission) => permissions.has(permission))
    const canSeePurchases = permissions.has('Purchase Challans') || permissions.has('Reports')
    const canSeeSales = permissions.has('Sale Challans') || permissions.has('Reports')
    const canSeeStock = ['Items', 'Purchase Challans', 'Sale Challans', 'Reports', 'Transfer', 'Item Opening Balances'].some((permission) => permissions.has(permission))
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const counts = {
      accounts: canSeeAccounts ? db.prepare('SELECT COUNT(*) AS count FROM accounts').get().count : null,
      items: canSeeItems ? db.prepare('SELECT COUNT(*) AS count FROM items').get().count : null,
      purchasesToday: canSeePurchases ? db.prepare("SELECT COALESCE(SUM(total), 0) AS total FROM challans WHERE type='PURCHASE' AND date=?").get(today).total : null,
      salesToday: canSeeSales ? db.prepare("SELECT COALESCE(SUM(total), 0) AS total FROM challans WHERE type='SALE' AND date=?").get(today).total : null,
      challansToday: canSeePurchases || canSeeSales ? db.prepare(`SELECT COUNT(*) AS count FROM challans WHERE date=? AND type IN (${[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean).map(() => '?').join(',')})`).get(today, ...[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean)).count : null,
    }
    const brandRows = (canSeePurchases || canSeeSales) ? db.prepare(`SELECT COALESCE(
        NULLIF(TRIM(cl.brand), ''),
        NULLIF(TRIM((SELECT iba.brand FROM item_brand_assignments iba WHERE iba.item_code = cl.item_code ORDER BY iba.rowid LIMIT 1)), ''),
        NULLIF(TRIM(i.brand), ''),
        'Unbranded'
      ) AS brand,
      SUM(CASE WHEN c.type='PURCHASE' THEN cl.amount ELSE 0 END) AS purchases,
      SUM(CASE WHEN c.type='SALE' THEN cl.amount ELSE 0 END) AS sales
      FROM challan_lines cl JOIN challans c ON c.number=cl.challan_number
      LEFT JOIN items i ON i.code=cl.item_code
      WHERE c.date=? AND c.type IN (${[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean).map(() => '?').join(',')})
      GROUP BY 1 ORDER BY brand COLLATE NOCASE`).all(today, ...[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean)) : []
    const brandTotals = brandRows.map((row) => ({ brand: row.brand, purchases: canSeePurchases ? row.purchases : null, sales: canSeeSales ? row.sales : null }))
    const recent = canSeePurchases || canSeeSales
      ? db.prepare(`SELECT number, type, date, party, total FROM challans WHERE type IN (${[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean).map(() => '?').join(',')}) ORDER BY date DESC, number DESC LIMIT 8`).all(...[canSeePurchases && 'PURCHASE', canSeeSales && 'SALE'].filter(Boolean))
      : []
    const stockedItems = canSeeStock ? db.prepare(`SELECT COUNT(*) AS count FROM (
      SELECT item_code FROM stock_movements GROUP BY item_code HAVING SUM(quantity) > 0
    )`).get().count : null
    return { today, counts, brandTotals, recent, canSeeRecent: canSeePurchases || canSeeSales, stockedItems }
  }

  function listChallans(type) {
    const documents = type
      ? db.prepare('SELECT number, type, date, description, party, location, total, add_on AS addOn, reduction FROM challans WHERE type=? ORDER BY date DESC, number DESC').all(type)
      : db.prepare('SELECT number, type, date, description, party, location, total, add_on AS addOn, reduction FROM challans ORDER BY date DESC, number DESC').all()
    const getLines = db.prepare(`SELECT cl.line_number AS lineNumber, cl.item_code AS itemCode, cl.item_label AS itemLabel,
      cl.quantity, cl.rate, cl.purchase_rate AS purchaseRate,
      CASE WHEN c.type='PURCHASE' THEN CASE WHEN cl.rate>0 THEN cl.purchase_rate*100.0/cl.rate-100 ELSE 0 END
        ELSE CASE WHEN cl.rate>0 THEN cl.sale_rate*100.0/cl.rate-100 ELSE 0 END END AS additionalRatePercent,
      cl.sale_rate AS saleRate,
      cl.amount, cl.discount_percent AS discountPercent, cl.discount_amount AS discountAmount, cl.brand, cl.category, COALESCE(NULLIF(cl.unit, ''), i.unit, 'Unit') AS unit
      FROM challan_lines cl JOIN challans c ON c.number=cl.challan_number
      LEFT JOIN items i ON i.code=cl.item_code WHERE cl.challan_number=? ORDER BY cl.line_number`)
    return documents.map((document) => ({ ...document, lines: getLines.all(document.number).map((line) => ({ ...line, itemCode: line.itemCode ?? '' })) }))
  }

  function getStock(itemCode, location) {
    return db.prepare('SELECT COALESCE(SUM(quantity), 0) AS quantity FROM stock_movements WHERE item_code=? AND location=?').get(itemCode, location).quantity
  }

  function listLocations() {
    return db.prepare('SELECT name FROM locations ORDER BY name COLLATE NOCASE').all().map((row) => row.name)
  }

  function saveLocation(input) {
    const name = required(typeof input === 'string' ? input : input?.name, 'Location name').replace(/\s+/g, ' ')
    if (name.length > 100) throw new Error('Location name must be 100 characters or fewer')
    const originalName = typeof input === 'object' && input ? String(input.originalName ?? '').trim() : ''
    if (originalName) {
      if (!db.prepare('SELECT 1 FROM locations WHERE name=?').get(originalName)) throw new Error('Location does not exist')
      if (db.prepare('SELECT 1 FROM locations WHERE name=? AND name<>?').get(name, originalName)) {
        throw new Error(`Location already exists: ${name}`)
      }
      db.transaction(() => {
        db.prepare('UPDATE locations SET name=? WHERE name=?').run(name, originalName)
        db.prepare('UPDATE stock_movements SET location=? WHERE location=?').run(name, originalName)
        db.prepare('UPDATE challans SET location=? WHERE location=?').run(name, originalName)
        db.prepare('UPDATE stock_transfers SET from_location=? WHERE from_location=?').run(name, originalName)
        db.prepare('UPDATE stock_transfers SET to_location=? WHERE to_location=?').run(name, originalName)
      })()
      recordAudit('LOCATION_RENAME', `${originalName} → ${name}`)
      return name
    }
    if (db.prepare('SELECT 1 FROM locations WHERE name=?').get(name)) throw new Error(`Location already exists: ${name}`)
    db.prepare('INSERT INTO locations(name) VALUES (?)').run(name)
    recordAudit('LOCATION_CREATE', name)
    return name
  }

  function deleteLocation(input) {
    const name = required(input, 'Location name')
    const normalized = name.toLocaleLowerCase()
    const used = db.prepare(`SELECT 1 FROM stock_movements WHERE lower(trim(location))=? UNION ALL SELECT 1 FROM challans WHERE lower(trim(location))=? UNION ALL SELECT 1 FROM stock_transfers WHERE lower(trim(from_location))=? OR lower(trim(to_location))=? LIMIT 1`).get(normalized, normalized, normalized, normalized)
    if (used) throw new Error('This location has recorded stock or challan activity and cannot be deleted')
    const result = db.prepare('DELETE FROM locations WHERE name=?').run(name)
    if (!result.changes) throw new Error('Location does not exist')
    recordAudit('LOCATION_DELETE', name)
  }

  function listStockMovements() {
    return db.prepare(`SELECT m.id, m.date, m.document, m.type, m.item_code AS itemCode, m.location,
      m.quantity, m.rate, m.amount, COALESCE(t.brand, '') AS brand, COALESCE(t.category, '') AS category
      FROM stock_movements m LEFT JOIN stock_transfers t ON t.transfer_id=m.document ORDER BY m.date DESC, m.id DESC`).all()
  }

  function listOpeningBalances() {
    return db.prepare(`SELECT m.id, m.date, m.document, m.item_code AS itemCode,
      i.description AS itemDescription, m.location, m.quantity, m.rate, m.amount
      FROM stock_movements m LEFT JOIN items i ON i.code=m.item_code
      WHERE m.type='OPENING' ORDER BY m.id DESC`).all()
  }

  function validOpeningDate(value) {
    const date = required(value, 'Opening date')
    const parsedDate = new Date(`${date}T00:00:00.000Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new Error('Opening date must be a real date in yyyy-MM-dd format')
    }
    return date
  }

  const addOpeningBalanceTransaction = db.transaction((input) => {
    const itemCode = required(input.itemCode, 'Item code')
    const item = db.prepare('SELECT purchase_rate AS rate FROM items WHERE code=?').get(itemCode)
    if (!item) throw new Error(`Unknown item: ${itemCode}`)
    const location = knownLocation(input.location)
    const quantity = positive(input.quantity, 'Opening quantity')
    const rate = Math.round(nonNegative(input.rate ?? item.rate, 'Opening rate'))
    const date = input.date ? validOpeningDate(input.date) : new Date().toISOString().slice(0, 10)
    const amount = quantity * rate
    db.prepare(`INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount)
      VALUES (?, 'OPENING', 'OPENING', ?, ?, ?, ?, ?)`).run(date, itemCode, location, quantity, rate, amount)
    recordAudit('OPENING_BALANCE_SAVE', `${itemCode} · ${location} · ${quantity}`)
    return { itemCode, location, quantity, rate, amount }
  })

  const updateOpeningBalanceTransaction = db.transaction((input) => {
    const id = Number(input.id)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Opening balance ID is invalid')
    const current = db.prepare(`SELECT id, item_code AS itemCode, location, quantity
      FROM stock_movements WHERE id=? AND type='OPENING'`).get(id)
    if (!current) throw new Error('Opening balance does not exist')
    const itemCode = required(input.itemCode, 'Item code')
    const item = db.prepare('SELECT code FROM items WHERE code=?').get(itemCode)
    if (!item) throw new Error(`Unknown item: ${itemCode}`)
    const location = knownLocation(input.location)
    const quantity = positive(input.quantity, 'Opening quantity')
    const rate = Math.round(nonNegative(input.rate, 'Opening rate'))
    const date = validOpeningDate(input.date)
    const currentOldBalance = getStock(current.itemCode, current.location)
    const oldBalanceAfterEdit = currentOldBalance - current.quantity
    if (current.itemCode === itemCode && current.location === location) {
      if (oldBalanceAfterEdit + quantity < 0) {
        throw new Error(`Cannot edit opening balance: ${itemCode} has downstream stock activity at ${location}`)
      }
    } else {
      if (oldBalanceAfterEdit < 0) {
        throw new Error(`Cannot move opening balance: ${current.itemCode} has downstream stock activity at ${current.location}`)
      }
      if (getStock(itemCode, location) + quantity < 0) {
        throw new Error('Opening balance would make stock negative')
      }
    }
    db.prepare(`UPDATE stock_movements SET date=?, item_code=?, location=?, quantity=?, rate=?, amount=?
      WHERE id=? AND type='OPENING'`).run(date, itemCode, location, quantity, rate, quantity * rate, id)
    recordAudit('OPENING_BALANCE_UPDATE', `${id} · ${itemCode} · ${location} · ${quantity}`)
  })

  const deleteOpeningBalanceTransaction = db.transaction((input) => {
    const id = Number(input)
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Opening balance ID is invalid')
    const movement = db.prepare(`SELECT item_code AS itemCode, location, quantity
      FROM stock_movements WHERE id=? AND type='OPENING'`).get(id)
    if (!movement) throw new Error('Opening balance does not exist')
    if (getStock(movement.itemCode, movement.location) - movement.quantity < 0) {
      throw new Error(`Cannot delete opening balance: ${movement.itemCode} has downstream stock activity at ${movement.location}`)
    }
    db.prepare('DELETE FROM stock_movements WHERE id=? AND type=\'OPENING\'').run(id)
    recordAudit('OPENING_BALANCE_DELETE', `${id} · ${movement.itemCode} · ${movement.location}`)
  })

  const transferStockTransaction = db.transaction((input) => {
    const itemCode = required(input.itemCode, 'Item code')
    if (!db.prepare('SELECT 1 FROM items WHERE code=?').get(itemCode)) throw new Error(`Unknown item: ${itemCode}`)
    const fromLocation = knownLocation(input.fromLocation, 'Source location')
    const toLocation = knownLocation(input.toLocation, 'Destination location')
    if (fromLocation === toLocation) throw new Error('Source and destination locations must differ')
    const quantity = positive(input.quantity, 'Transfer quantity')
    // This transaction already owns the write lock; allocate within it without
    // attempting to start a nested better-sqlite3 transaction.
    const transferId = allocateOfficeId('transfer')
    const date = new Date().toISOString().slice(0, 10)
    db.prepare(`INSERT INTO stock_transfers(transfer_id, transfer_date, item_code, from_location, to_location, quantity, brand, category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(transferId, date, itemCode, fromLocation, toLocation, quantity, String(input.brand || '').trim(), String(input.category || '').trim())
    const insert = db.prepare(`INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0)`)
    insert.run(date, transferId, 'TRANSFER OUT', itemCode, fromLocation, -quantity)
    insert.run(date, transferId, 'TRANSFER IN', itemCode, toLocation, quantity)
    recordAudit('STOCK_TRANSFER', `${transferId} · ${itemCode} · ${quantity} · ${fromLocation} → ${toLocation}`)
    return { transferId, date, itemCode, fromLocation, toLocation, quantity, brand: String(input.brand || '').trim(), category: String(input.category || '').trim() }
  })

  const updateTransferTransaction = db.transaction((input) => {
    const id = required(input.transferId, 'Transfer ID')
    const old = db.prepare('SELECT transfer_id, transfer_date, item_code, from_location, to_location, quantity FROM stock_transfers WHERE transfer_id=?').get(id)
    if (!old) throw new Error('Transfer does not exist')
    const itemCode = required(input.itemCode, 'Item code')
    if (!db.prepare('SELECT 1 FROM items WHERE code=?').get(itemCode)) throw new Error(`Unknown item: ${itemCode}`)
    const fromLocation = knownLocation(input.fromLocation, 'Source location')
    const toLocation = knownLocation(input.toLocation, 'Destination location')
    if (fromLocation === toLocation) throw new Error('Source and destination locations must differ')
    const quantity = positive(input.quantity, 'Transfer quantity')
    db.prepare('DELETE FROM stock_movements WHERE document=? AND type IN (\'TRANSFER OUT\', \'TRANSFER IN\')').run(id)
    db.prepare('DELETE FROM stock_transfers WHERE transfer_id=?').run(id)
    if (getStock(itemCode, fromLocation) < quantity) throw new Error(`Insufficient stock for transfer: ${itemCode} has ${getStock(itemCode, fromLocation)} at ${fromLocation}`)
    db.prepare(`INSERT INTO stock_transfers(transfer_id, transfer_date, item_code, from_location, to_location, quantity, brand, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, old.transfer_date, itemCode, fromLocation, toLocation, quantity, String(input.brand || '').trim(), String(input.category || '').trim())
    const insert = db.prepare(`INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount) VALUES (?, ?, ?, ?, ?, ?, 0, 0)`)
    insert.run(old.transfer_date, id, 'TRANSFER OUT', itemCode, fromLocation, -quantity)
    insert.run(old.transfer_date, id, 'TRANSFER IN', itemCode, toLocation, quantity)
    for (const [checkItem, location] of [[old.item_code, old.from_location], [old.item_code, old.to_location], [itemCode, fromLocation], [itemCode, toLocation]]) {
      const balance = getStock(checkItem, location)
      if (balance < 0) throw new Error(`Cannot update transfer: ${checkItem} would have negative stock at ${location}`)
    }
    recordAudit('STOCK_TRANSFER_UPDATE', `${id} · ${itemCode} · ${quantity} · ${fromLocation} → ${toLocation}`)
  })

  const deleteTransferTransaction = db.transaction((id) => {
    const transfer = db.prepare('SELECT item_code, from_location, to_location FROM stock_transfers WHERE transfer_id=?').get(id)
    if (!transfer) throw new Error('Transfer does not exist')
    db.prepare('DELETE FROM stock_movements WHERE document=? AND type IN (\'TRANSFER OUT\', \'TRANSFER IN\')').run(id)
    db.prepare('DELETE FROM stock_transfers WHERE transfer_id=?').run(id)
    for (const location of [transfer.from_location, transfer.to_location]) {
      const balance = getStock(transfer.item_code, location)
      if (balance < 0) throw new Error(`Cannot delete transfer: ${transfer.item_code} would have negative stock at ${location}`)
    }
    recordAudit('STOCK_TRANSFER_DELETE', `${id} · ${transfer.item_code}`)
  })

  function listVouchers(types = null) {
    const headers = types?.length
      ? db.prepare(`SELECT number, date, narration, reference, voucher_type AS type, payment_method AS paymentMethod, cheque_number AS chequeNumber FROM vouchers WHERE voucher_type IN (${types.map(() => '?').join(',')}) ORDER BY date DESC, number DESC`).all(...types)
      : db.prepare(`SELECT number, date, narration, reference, voucher_type AS type, payment_method AS paymentMethod, cheque_number AS chequeNumber FROM vouchers ORDER BY date DESC, number DESC`).all()
    const lines = db.prepare(`SELECT line_number AS lineNumber, account_code AS accountCode, debit, credit,
      payment_method AS paymentMethod, cheque_number AS chequeNumber, narration,
      (system_generated <> 0) AS systemGenerated
      FROM voucher_lines WHERE voucher_number=? ORDER BY line_number`)
    return headers.map((voucher) => ({ ...voucher, lines: lines.all(voucher.number) }))
  }

  function validateVoucher(input) {
    const number = required(input.number, 'Voucher number')
    const date = required(input.date, 'Voucher date')
    const parsedDate = new Date(`${date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('Voucher date must be a real date in yyyy-MM-dd format')
    const type = String(input.type || 'VOUCHER').trim().toUpperCase()
    if (!['VOUCHER', 'JOURNAL VOUCHER', 'PAYMENT', 'RECEIPT'].includes(type)) throw new Error('Voucher type is not supported')
    if (!Array.isArray(input.lines) || input.lines.length < 1) throw new Error('A voucher needs at least one line')
    const lines = input.lines.map((line) => {
      const accountCode = required(line.accountCode, 'Account')
      if (!findAccount.get(accountCode)) throw new Error(`Unknown account: ${accountCode}`)
      const debit = nonNegative(line.debit, 'Debit')
      const credit = nonNegative(line.credit, 'Credit')
      if (debit > 0 && credit > 0) throw new Error('A voucher line cannot have both debit and credit')
      if (debit === 0 && credit === 0) throw new Error('Each voucher line needs a debit or credit amount')
      const paymentMethod = type === 'JOURNAL VOUCHER' ? String(line.paymentMethod || '').trim().toUpperCase() : ''
      const chequeNumber = type === 'JOURNAL VOUCHER' && paymentMethod === 'CHEQUE' ? required(line.chequeNumber, 'Cheque ID') : ''
      if (paymentMethod && !['CASH', 'CHEQUE'].includes(paymentMethod)) throw new Error('Cash / Cheque value is not supported')
      if (chequeNumber && !db.prepare('SELECT 1 FROM cheques WHERE number=?').get(chequeNumber)) throw new Error(`Selected cheque ID does not exist: ${chequeNumber}`)
      return { accountCode, debit, credit, paymentMethod, chequeNumber, narration: String(line.narration || '').trim(), systemGenerated: line.systemGenerated === true }
    })
    const debitTotal = lines.reduce((sum, line) => sum + line.debit, 0)
    const creditTotal = lines.reduce((sum, line) => sum + line.credit, 0)
    if (type !== 'JOURNAL VOUCHER' && Math.abs(debitTotal - creditTotal) > 1e-8) throw new Error('Debit and credit totals must balance')
    const paymentMethod = ''
    const chequeNumber = ['PAYMENT', 'RECEIPT'].includes(type) && input.chequeNumber ? required(input.chequeNumber, 'Cheque ID') : ''
    if (chequeNumber && !db.prepare('SELECT 1 FROM cheques WHERE number=?').get(chequeNumber)) throw new Error('Selected cheque ID does not exist')
    return { number, date, type, narration: String(input.narration || '').trim(), reference: String(input.reference || '').trim(), paymentMethod, chequeNumber, lines }
  }

  function voucherSuspenseAccount() {
    const existing = db.prepare("SELECT code FROM accounts WHERE system_managed=1 AND lower(description)='voucher suspense' ORDER BY code LIMIT 1").get()
    if (existing) return existing.code
    const parentCode = db.prepare("SELECT code FROM accounts WHERE parent_code IS NULL AND lower(description)='liabilities' ORDER BY code LIMIT 1").get()?.code ?? ''
    const code = nextAccountCode(parentCode)
    db.prepare("INSERT INTO accounts(code,description,parent_code,opening_balance,opening_balance_side,account_type,system_managed) VALUES(?,'Voucher Suspense',?,0,'DEBIT','UNCLASSIFIED',1)").run(code, parentCode || null)
    recordAudit('VOUCHER_SUSPENSE_ACCOUNT_AUTO_CREATE', code)
    return code
  }

  const saveVoucherTransaction = db.transaction((input) => {
    let voucher = validateVoucher(input)
    const existing = db.prepare('SELECT number, date, narration, reference, voucher_type AS type, payment_method AS paymentMethod, cheque_number AS chequeNumber FROM vouchers WHERE number=?').get(voucher.number)
    const exists = Boolean(existing)
    const update = Boolean(input.update)
    if (exists && !update) throw new Error(`Voucher number already exists: ${voucher.number}`)
    if (!exists && update) throw new Error('Voucher does not exist')
    if (exists) {
      const existingType = getVoucherType(voucher.number)
      if (existingType !== voucher.type) throw new Error('An existing voucher cannot be changed to another voucher type')
      if (input.__baseline) {
        const current = { ...existing, lines: db.prepare('SELECT account_code AS accountCode, debit, credit, payment_method AS paymentMethod, cheque_number AS chequeNumber, narration, 0 AS systemGenerated FROM voucher_lines WHERE voucher_number=? AND system_generated=0 ORDER BY line_number').all(voucher.number) }
        const baseline = { ...input.__baseline, lines: input.__baseline.lines?.filter((line) => !line.systemGenerated) }
        const merged = mergeConcurrentFields(current, baseline, voucher, [['date'], ['narration'], ['reference'], ['paymentMethod'], ['chequeNumber'], ['lines', 'lines']], 'voucher')
        voucher = validateVoucher({ ...voucher, ...merged })
      }
      db.prepare('UPDATE vouchers SET date=?, narration=?, reference=?, voucher_type=?, payment_method=?, cheque_number=? WHERE number=?')
        .run(voucher.date, voucher.narration, voucher.reference, voucher.type, voucher.paymentMethod, voucher.chequeNumber, voucher.number)
      db.prepare('DELETE FROM voucher_lines WHERE voucher_number=?').run(voucher.number)
    } else {
      db.prepare('INSERT INTO vouchers(number,date,narration,reference,voucher_type,payment_method,cheque_number) VALUES (?,?,?,?,?,?,?)')
        .run(voucher.number, voucher.date, voucher.narration, voucher.reference, voucher.type, voucher.paymentMethod, voucher.chequeNumber)
    }
    if (voucher.type === 'JOURNAL VOUCHER') {
      const debitTotal = voucher.lines.reduce((sum, line) => sum + line.debit, 0)
      const creditTotal = voucher.lines.reduce((sum, line) => sum + line.credit, 0)
      const difference = debitTotal - creditTotal
      if (Math.abs(difference) > 1e-8) {
        voucher.lines.push({
          accountCode: voucherSuspenseAccount(),
          debit: difference < 0 ? -difference : 0,
          credit: difference > 0 ? difference : 0,
          paymentMethod: '',
          chequeNumber: '',
          narration: 'Automatic balancing adjustment',
          systemGenerated: true,
        })
      }
    }
    const insert = db.prepare('INSERT INTO voucher_lines(voucher_number,line_number,account_code,debit,credit,payment_method,cheque_number,narration,system_generated) VALUES (?,?,?,?,?,?,?,?,?)')
    voucher.lines.forEach((line, index) => insert.run(voucher.number, index + 1, line.accountCode, line.debit, line.credit, line.paymentMethod, line.chequeNumber, line.narration, line.systemGenerated ? 1 : 0))
    recordAudit(exists ? 'VOUCHER_UPDATE' : `${voucher.type.replaceAll(' ', '_')}_POST`, voucher.number)
    return voucher
  })

  function deleteVoucher(numberInput) {
    const number = required(numberInput, 'Voucher number')
    const existing = db.prepare('SELECT voucher_type AS type FROM vouchers WHERE number=?').get(number)
    if (!existing) throw new Error('Voucher does not exist')
    db.transaction(() => {
      db.prepare('DELETE FROM voucher_lines WHERE voucher_number=?').run(number)
      db.prepare('DELETE FROM vouchers WHERE number=?').run(number)
      recordAudit('VOUCHER_DELETE', `${number} · ${existing.type}`)
    })()
  }

  function getVoucherType(number) {
    return db.prepare('SELECT voucher_type AS type FROM vouchers WHERE number=?').get(String(number))?.type ?? null
  }

  const postChallanTransaction = db.transaction((input) => {
    const type = String(input.type || '').toUpperCase()
    if (!['PURCHASE', 'SALE'].includes(type)) throw new Error('Challan type must be Purchase or Sale')
    const number = required(input.number, 'Challan number')
    const date = required(input.date, 'Challan date')
    const description = String(input.description || '').trim()
    const party = required(input.party, 'Party')
    const location = knownLocation(input.location)
    const parsedDate = new Date(`${date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('Date must be a real date in yyyy-MM-dd format')
    if (!Array.isArray(input.lines) || input.lines.length === 0) throw new Error('Add at least one item line')
    if (db.prepare('SELECT 1 FROM challans WHERE number=?').get(number)) throw new Error(`Challan number already exists: ${number}`)

    const lines = input.lines.map((line, index) => {
      const itemCode = String(line.itemCode || '').trim()
      const itemLabel = String(line.itemLabel || '').trim()
      const item = itemCode ? db.prepare('SELECT code, description, unit, sale_rate, purchase_rate, item_rate FROM items WHERE code=?').get(itemCode) : null
      if (itemCode && !item) throw new Error(`Unknown item: ${itemCode}`)
      if (!itemCode && !itemLabel) throw new Error('Choose a catalog item or enter a line label')
      const quantity = positive(line.quantity, 'Quantity')
      const rate = nonNegative(line.rate ?? (item ? type === 'PURCHASE' ? item.purchase_rate : item.sale_rate : 0), 'Item rate')
      const additionalRatePercent = line.additionalRatePercent === undefined
        ? undefined
        : validAdditionalRatePercent(line.additionalRatePercent)
      const discountPercent = line.discountPercent === undefined
        ? Math.max(0, -(additionalRatePercent ?? 0))
        : validDiscountPercent(line.discountPercent)
      const purchaseRate = nonNegative(
        type === 'PURCHASE' && additionalRatePercent !== undefined
          ? rate * (100 + additionalRatePercent) / 100
          : type === 'SALE'
            ? line.purchaseRate ?? item?.item_rate ?? 0
            : line.purchaseRate ?? item?.purchase_rate ?? rate,
        'Purchase rate',
      )
      const saleRate = nonNegative(
        type === 'SALE' && additionalRatePercent !== undefined
          ? rate * (100 + additionalRatePercent) / 100
          : line.saleRate ?? item?.sale_rate ?? rate,
        'Sale rate',
      )
      const purchaseRateRatioPercent = rate > 0 ? purchaseRate * 100 / rate : 0
      const saleRateRatioPercent = rate > 0 ? saleRate * 100 / rate : 0
      const resolvedAdditionalRatePercent = additionalRatePercent ??
        (rate > 0
          ? ((type === 'PURCHASE' ? purchaseRate : saleRate) * 100 / rate) - 100
          : 0)
      const gross = quantity * rate
      const discountAmount = nonNegative(
        line.discountAmount ?? gross * discountPercent / 100,
        'Discount amount',
      )
      if (discountAmount > gross) throw new Error('Discount cannot exceed line value')
      const amount = nonNegative(line.amount ?? gross - discountAmount, 'Applied amount')
      if (Math.abs(amount - (gross - discountAmount)) > 1e-8) {
        recordAudit('CHALLAN_AMOUNT_WARNING', `${number} · line ${index + 1} · applied ${amount} · expected ${gross - discountAmount}`)
      }
      const unit = String(line.unit || item?.unit || 'Unit').trim()
      return { itemCode: itemCode || null, itemLabel: itemCode ? null : itemLabel, quantity, rate, purchaseRate, saleRate, additionalRatePercent: resolvedAdditionalRatePercent, purchaseRateRatioPercent, saleRateRatioPercent, discountPercent, discountAmount, brand: String(line.brand ?? ''), category: String(line.category ?? ''), unit, amount }
    })
    if (type === 'SALE') {
      const quantitiesByItem = new Map()
      for (const line of lines) {
        if (line.itemCode) quantitiesByItem.set(line.itemCode, (quantitiesByItem.get(line.itemCode) || 0) + line.quantity)
      }
      for (const [itemCode, quantity] of quantitiesByItem) {
        if (getStock(itemCode, location) < quantity) throw new Error(`Insufficient stock for ${itemCode} at ${location}`)
      }
    }
    const lineTotal = lines.reduce((sum, line) => sum + line.amount, 0)
    const addOn = nonNegative(input.addOn ?? 0, 'Add on')
    const reduction = nonNegative(input.reduction ?? 0, 'Reduction')
    if (reduction > lineTotal + addOn) throw new Error('Reduction cannot exceed the challan total after add on')
    const total = lineTotal + addOn - reduction
    db.prepare('INSERT INTO challans(number, type, date, description, party, location, total, add_on, reduction) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(number, type, date, description, party, location, total, addOn, reduction)
    const insertLine = db.prepare('INSERT INTO challan_lines(challan_number, line_number, item_code, item_label, quantity, rate, amount, purchase_rate, purchase_rate_percent, sale_rate, sale_rate_percent, discount_percent, discount_amount, brand, category, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const insertMovement = db.prepare('INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    lines.forEach((line, index) => {
      const signedQuantity = type === 'PURCHASE' ? line.quantity : -line.quantity
      insertLine.run(number, index + 1, line.itemCode, line.itemLabel, line.quantity, line.rate, line.amount, line.purchaseRate, line.purchaseRateRatioPercent, line.saleRate, line.saleRateRatioPercent, line.discountPercent, line.discountAmount, line.brand, line.category, line.unit)
      if (line.itemCode) insertMovement.run(date, number, type, line.itemCode, location, signedQuantity, line.amount / line.quantity, Math.sign(signedQuantity) * line.amount)
    })
    recordAudit('CHALLAN_POST', number)
    return { number, type, date, description, party, location, addOn, reduction, total, lines }
  })

  const updateChallanTransaction = db.transaction((input) => {
    const number = required(input.number, 'Challan number')
    const existing = db.prepare('SELECT number, type, date, description, party, location, add_on AS addOn, reduction FROM challans WHERE number=?').get(number)
    if (!existing) throw new Error('Challan does not exist')
    const type = existing.type
    if (input.type && String(input.type).toUpperCase() !== type) throw new Error('A challan cannot be changed from purchase to sale or vice versa')
    const current = { ...existing, lines: db.prepare(`SELECT cl.item_code AS itemCode, cl.item_label AS itemLabel,
      cl.quantity, cl.rate, cl.purchase_rate AS purchaseRate,
      CASE WHEN ?='PURCHASE' THEN CASE WHEN cl.rate>0 THEN cl.purchase_rate*100.0/cl.rate-100 ELSE 0 END
        ELSE CASE WHEN cl.rate>0 THEN cl.sale_rate*100.0/cl.rate-100 ELSE 0 END END AS additionalRatePercent,
      cl.sale_rate AS saleRate,
      cl.amount, cl.discount_percent AS discountPercent, cl.discount_amount AS discountAmount, cl.brand, cl.category, COALESCE(NULLIF(cl.unit, ''), i.unit, 'Unit') AS unit
      FROM challan_lines cl LEFT JOIN items i ON i.code=cl.item_code
      WHERE cl.challan_number=? ORDER BY cl.line_number`).all(type, number) }
    const proposed = { date: input.date, description: String(input.description || '').trim(), party: input.party, location: input.location, addOn: input.addOn ?? 0, reduction: input.reduction ?? 0, lines: input.lines }
    const changes = input.__baseline
      ? mergeConcurrentFields(current, input.__baseline, proposed, [['date'], ['description'], ['party'], ['location'], ['addOn'], ['reduction'], ['lines', 'lines']], 'challan')
      : proposed
    const date = required(changes.date, 'Challan date')
    const parsedDate = new Date(`${date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) throw new Error('Date must be a real date in yyyy-MM-dd format')
    const party = required(changes.party, 'Party')
    const location = knownLocation(changes.location)
    if (!Array.isArray(changes.lines) || changes.lines.length === 0) throw new Error('Add at least one item line')

    const oldMovements = db.prepare('SELECT DISTINCT item_code AS itemCode, location FROM stock_movements WHERE document=?').all(number)
    // Replace the challan's stock movements inside the same transaction.
    db.prepare('DELETE FROM stock_movements WHERE document=?').run(number)
    const lines = changes.lines.map((line, index) => {
      const itemCode = String(line.itemCode || '').trim()
      const itemLabel = String(line.itemLabel || '').trim()
      const item = itemCode ? db.prepare('SELECT description, sale_rate, purchase_rate, item_rate FROM items WHERE code=?').get(itemCode) : null
      if (itemCode && !item) throw new Error(`Unknown item: ${itemCode}`)
      if (!itemCode && !itemLabel) throw new Error('Choose a catalog item or enter a line label')
      const quantity = positive(line.quantity, 'Quantity')
      const rate = nonNegative(line.rate ?? (item ? type === 'PURCHASE' ? item.purchase_rate : item.sale_rate : 0), 'Item rate')
      const additionalRatePercent = line.additionalRatePercent === undefined
        ? undefined
        : validAdditionalRatePercent(line.additionalRatePercent)
      const discountPercent = line.discountPercent === undefined
        ? Math.max(0, -(additionalRatePercent ?? 0))
        : validDiscountPercent(line.discountPercent)
      const purchaseRate = nonNegative(
        type === 'PURCHASE' && additionalRatePercent !== undefined
          ? rate * (100 + additionalRatePercent) / 100
          : type === 'SALE'
            ? line.purchaseRate ?? item?.item_rate ?? 0
            : line.purchaseRate ?? item?.purchase_rate ?? rate,
        'Purchase rate',
      )
      const saleRate = nonNegative(
        type === 'SALE' && additionalRatePercent !== undefined
          ? rate * (100 + additionalRatePercent) / 100
          : line.saleRate ?? item?.sale_rate ?? rate,
        'Sale rate',
      )
      const purchaseRateRatioPercent = rate > 0 ? purchaseRate * 100 / rate : 0
      const saleRateRatioPercent = rate > 0 ? saleRate * 100 / rate : 0
      const resolvedAdditionalRatePercent = additionalRatePercent ??
        (rate > 0
          ? ((type === 'PURCHASE' ? purchaseRate : saleRate) * 100 / rate) - 100
          : 0)
      const gross = quantity * rate
      const discountAmount = nonNegative(
        line.discountAmount ?? gross * discountPercent / 100,
        'Discount amount',
      )
      if (discountAmount > gross) throw new Error('Discount cannot exceed line value')
      const amount = nonNegative(line.amount ?? gross - discountAmount, 'Applied amount')
      if (Math.abs(amount - (gross - discountAmount)) > 1e-8) {
        recordAudit('CHALLAN_AMOUNT_WARNING', `${number} · line ${index + 1} · applied ${amount} · expected ${gross - discountAmount}`)
      }
      const unit = String(line.unit || item?.unit || 'Unit').trim()
      return { itemCode: itemCode || null, itemLabel: itemCode ? null : itemLabel, quantity, rate, purchaseRate, saleRate, additionalRatePercent: resolvedAdditionalRatePercent, purchaseRateRatioPercent, saleRateRatioPercent, discountPercent, discountAmount, brand: String(line.brand ?? ''), category: String(line.category ?? ''), unit, amount }
    })
    if (type === 'SALE') {
      const quantitiesByItem = new Map()
      for (const line of lines) {
        if (line.itemCode) quantitiesByItem.set(line.itemCode, (quantitiesByItem.get(line.itemCode) || 0) + line.quantity)
      }
      for (const [itemCode, quantity] of quantitiesByItem) {
        if (getStock(itemCode, location) < quantity) throw new Error(`Insufficient stock for ${itemCode} at ${location}`)
      }
    }
    const lineTotal = lines.reduce((sum, line) => sum + line.amount, 0)
    const addOn = nonNegative(changes.addOn ?? 0, 'Add on')
    const reduction = nonNegative(changes.reduction ?? 0, 'Reduction')
    if (reduction > lineTotal + addOn) throw new Error('Reduction cannot exceed the challan total after add on')
    const total = lineTotal + addOn - reduction
    const description = String(changes.description || '').trim()
    db.prepare('UPDATE challans SET date=?, description=?, party=?, location=?, total=?, add_on=?, reduction=? WHERE number=?').run(date, description, party, location, total, addOn, reduction, number)
    db.prepare('DELETE FROM challan_lines WHERE challan_number=?').run(number)
    const insertLine = db.prepare('INSERT INTO challan_lines(challan_number, line_number, item_code, item_label, quantity, rate, amount, purchase_rate, purchase_rate_percent, sale_rate, sale_rate_percent, discount_percent, discount_amount, brand, category, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const insertMovement = db.prepare('INSERT INTO stock_movements(date, document, type, item_code, location, quantity, rate, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    lines.forEach((line, index) => {
      const signedQuantity = type === 'PURCHASE' ? line.quantity : -line.quantity
      insertLine.run(number, index + 1, line.itemCode, line.itemLabel, line.quantity, line.rate, line.amount, line.purchaseRate, line.purchaseRateRatioPercent, line.saleRate, line.saleRateRatioPercent, line.discountPercent, line.discountAmount, line.brand, line.category, line.unit)
      if (line.itemCode) insertMovement.run(date, number, type, line.itemCode, location, signedQuantity, line.amount / line.quantity, Math.sign(signedQuantity) * line.amount)
    })
    const affected = new Map(oldMovements.map((movement) => [`${movement.itemCode}\u0000${movement.location}`, movement]))
    for (const line of lines) {
      if (line.itemCode) affected.set(`${line.itemCode}\u0000${location}`, { itemCode: line.itemCode, location })
    }
    for (const movement of affected.values()) {
      if (getStock(movement.itemCode, movement.location) < -1e-9) {
        throw new Error(`This change would leave ${movement.itemCode} below zero stock at ${movement.location}`)
      }
    }
    recordAudit('CHALLAN_UPDATE', number)
    return { number, type, date, description, party, location, addOn, reduction, total, lines }
  })

  const deleteChallanTransaction = db.transaction((numberInput) => {
    const number = required(numberInput, 'Challan number')
    const existing = db.prepare('SELECT number, type FROM challans WHERE number=?').get(number)
    if (!existing) throw new Error('Challan does not exist')
    const movements = db.prepare('SELECT DISTINCT item_code AS itemCode, location FROM stock_movements WHERE document=?').all(number)
    db.prepare('DELETE FROM stock_movements WHERE document=?').run(number)
    if (existing.type === 'PURCHASE') {
      for (const movement of movements) {
        if (getStock(movement.itemCode, movement.location) < -1e-9) {
          throw new Error(`Cannot delete this purchase: later sales would leave ${movement.itemCode} below zero stock at ${movement.location}`)
        }
      }
    }
    db.prepare('DELETE FROM challan_lines WHERE challan_number=?').run(number)
    db.prepare('DELETE FROM challans WHERE number=?').run(number)
    recordAudit('CHALLAN_DELETE', number)
  })

  function saveCheque(input) {
    const existingCheque = db.prepare(`SELECT bank_account_code AS bankAccountCode
      FROM cheques WHERE number=?`).get(String(input.number || '').trim())
    let cheque = {
      number: required(input.number, 'Cheque number'),
      receivedDate: String(input.receivedDate || '').trim(),
      date: required(input.date, 'Cheque date'), party: required(input.party, 'Party'),
      amount: positive(input.amount, 'Amount'), status: required(input.status, 'Status').toUpperCase(),
      checkNumber: String(input.checkNumber || ''),
      bankName: input.bankName == null ? null : String(input.bankName), bankBranch: input.bankBranch == null ? null : String(input.bankBranch),
      direction: String(input.direction || '').toUpperCase(), bankAccountCode: String(input.bankAccountCode || '').trim(), bankAccountNumber: String(input.bankAccountNumber || '').trim(), clearedDate: String(input.clearedDate || '').trim(),
    }
    if (input.__baseline) {
      const current = db.prepare(`SELECT number, bank_code AS bankCode, received_date AS receivedDate, cheque_date AS date, party, amount,
        status, manual_id AS checkNumber, direction, bank_account_code AS bankAccountCode, bank_account_number AS bankAccountNumber, cleared_date AS clearedDate FROM cheques WHERE number=?`).get(cheque.number)
      const merged = mergeConcurrentFields(current, input.__baseline, cheque,
        [['receivedDate'], ['date'], ['party'], ['amount', 'number'], ['status'], ['checkNumber'], ['direction'], ['bankAccountCode'], ['bankAccountNumber'], ['clearedDate']], 'cheque')
      cheque = { ...cheque, ...merged }
    }
    const chequeDate = new Date(`${cheque.date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cheque.date) || Number.isNaN(chequeDate.getTime()) || chequeDate.toISOString().slice(0, 10) !== cheque.date) throw new Error('Cheque date must be a real date in yyyy-MM-dd format')
    if (!['PENDING', 'CLEARED', 'BOUNCED'].includes(cheque.status)) throw new Error('Cheque status is not supported')
    if (cheque.status === 'CLEARED') {
      if (!['PAYMENT', 'RECEIPT'].includes(cheque.direction)) throw new Error('Choose whether this cleared cheque is a payment or receipt')
      if (!findAccount.get(cheque.party)) throw new Error('The cheque party must be a Chart of Accounts account')
      const clearedDate = new Date(`${cheque.clearedDate}T00:00:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cheque.clearedDate) || Number.isNaN(clearedDate.getTime()) || clearedDate.toISOString().slice(0, 10) !== cheque.clearedDate) throw new Error('Enter a real cheque clearing date in yyyy-MM-dd format')
    }
    return db.transaction(() => {
      if (input.bankName != null) {
        const bankName = required(String(input.bankName), 'Bank name')
        const bankBranch = String(input.bankBranch || '').trim()
        let parent = db.prepare(`SELECT bank.code FROM accounts bank JOIN accounts assets ON assets.code=bank.parent_code
          WHERE lower(bank.description)='banks' AND lower(assets.description)='assets' ORDER BY bank.code LIMIT 1`).get()
        if (!parent) {
          const assets = db.prepare("SELECT code FROM accounts WHERE lower(description)='assets' ORDER BY code LIMIT 1").get()
          if (!assets) throw new Error('Create the Assets account before adding bank details')
          const code = nextAccountCode(assets.code)
          db.prepare("INSERT INTO accounts(code,description,parent_code,system_managed) VALUES(?,'BANKS',?,1)").run(code, assets.code)
          recordAudit('BANK_GROUP_AUTO_CREATE', code)
          parent = { code }
        }
        const existingBankAccount = db.prepare(`SELECT code FROM accounts
          WHERE system_managed=1 AND parent_code=? AND bank_name=? COLLATE NOCASE
            AND bank_branch=? COLLATE NOCASE LIMIT 1`).get(parent.code, bankName, bankBranch)
        if (existingBankAccount) {
          cheque.bankAccountCode = existingBankAccount.code
          db.prepare('UPDATE accounts SET description=?, bank_name=?, bank_branch=? WHERE code=?')
            .run(bankBranch ? `${bankName} — ${bankBranch}` : bankName, bankName, bankBranch, cheque.bankAccountCode)
        } else {
          cheque.bankAccountCode = nextAccountCode(parent.code)
          db.prepare(`INSERT INTO accounts(code,description,parent_code,bank_name,bank_branch,system_managed)
            VALUES(?,?,?,?,?,1)`).run(cheque.bankAccountCode, bankBranch ? `${bankName} — ${bankBranch}` : bankName, parent.code, bankName, bankBranch)
          recordAudit('BANK_ACCOUNT_AUTO_CREATE', cheque.bankAccountCode)
        }
      }
      const selectedAccount = findAccount.get(cheque.bankAccountCode)
      const isCashBankAccount = db.prepare(`WITH RECURSIVE cash_bank_accounts(code) AS (
        SELECT account.code FROM accounts account JOIN accounts root ON root.code=account.parent_code
        JOIN accounts assets ON assets.code=root.parent_code
        WHERE lower(root.description)='banks' AND lower(assets.description)='assets'
        UNION ALL SELECT child.code FROM accounts child JOIN cash_bank_accounts parent ON child.parent_code=parent.code
      ) SELECT EXISTS(SELECT 1 FROM cash_bank_accounts WHERE code=?) AS is_cash_bank`).get(cheque.bankAccountCode).is_cash_bank
      if (!selectedAccount || !isCashBankAccount) throw new Error('Select an account under Assets / BANKS in Chart of Accounts')
      const previous = db.prepare('SELECT status FROM cheques WHERE number=?').get(cheque.number)
      db.prepare(`INSERT INTO cheques(number, bank_code, received_date, cheque_date, party, amount, status, manual_id, direction, bank_account_code, bank_account_number, cleared_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(number) DO UPDATE SET bank_code=excluded.bank_code, received_date=excluded.received_date, cheque_date=excluded.cheque_date,
          party=excluded.party, amount=excluded.amount, status=excluded.status, manual_id=excluded.manual_id,
          direction=excluded.direction, bank_account_code=excluded.bank_account_code, bank_account_number=excluded.bank_account_number, cleared_date=excluded.cleared_date`)
        .run(cheque.number, '', cheque.receivedDate, cheque.date, cheque.party, cheque.amount, cheque.status, cheque.checkNumber, cheque.direction, cheque.bankAccountCode, cheque.bankAccountNumber, cheque.clearedDate)
      // Status history represents transitions, not ordinary edits to cheque details.
      if (!previous || previous.status !== cheque.status) {
        db.prepare('INSERT INTO cheque_status_history(cheque_number, status, changed_at) VALUES (?, ?, ?)')
          .run(cheque.number, cheque.status, now())
      }
      recordAudit('CHEQUE_SAVE', cheque.number)
      return cheque
    })()
  }

  function listCheques() {
    return db.prepare(`SELECT number, bank_account_code AS bankAccountCode, received_date AS receivedDate, cheque_date AS date, party, amount,
      status, manual_id AS checkNumber, direction, bank_account_number AS bankAccountNumber, cleared_date AS clearedDate FROM cheques ORDER BY cheque_date DESC, number DESC`).all()
  }

  const deleteChequeTransaction = db.transaction((numberInput) => {
    const number = required(numberInput, 'Cheque number')
    if (!db.prepare('SELECT 1 FROM cheques WHERE number=?').get(number)) throw new Error('Cheque does not exist')
    if (db.prepare('SELECT 1 FROM vouchers WHERE cheque_number=? UNION ALL SELECT 1 FROM voucher_lines WHERE cheque_number=? LIMIT 1').get(number, number)) throw new Error('This cheque is linked to a saved voucher and cannot be deleted')
    db.prepare('DELETE FROM cheque_status_history WHERE cheque_number=?').run(number)
    db.prepare('DELETE FROM cheques WHERE number=?').run(number)
    recordAudit('CHEQUE_DELETE', number)
  })

  return {
    close: () => db.close(), backupTo, exportData, verifyDatabase, recordDatabaseRestore,
    nextId: (entity) => nextOfficeId(entity),
    getDashboard, getCompanyProfile, hasCompanyProfile, saveCompanyProfile, hasAdminToolsPassword, configureAdminToolsPassword, verifyAdminToolsPassword, listAccounts, saveAccount, deleteAccount,
    listItems, listItemAttributes, listItemCategories, saveItemCategory, saveItemAttribute, itemBrandUsage, deleteItemBrand, renameItemBrand, renameItemCategory, deleteItemCategory, renameItemUnit, deleteItemUnit, saveItem, deleteItem, listBanks, saveBank, deleteBank,
    listChallans, postChallan: (input) => postChallanTransaction(input), updateChallan: (input) => updateChallanTransaction(input), deleteChallan: (number) => deleteChallanTransaction(number),
    getStock, listLocations, saveLocation, deleteLocation, listStockMovements, listOpeningBalances,
    addOpeningBalance: (input) => addOpeningBalanceTransaction(input),
    updateOpeningBalance: (input) => updateOpeningBalanceTransaction(input),
    deleteOpeningBalance: (id) => deleteOpeningBalanceTransaction(id),
    transferStock: (input) => transferStockTransaction(input),
    updateTransfer: (input) => updateTransferTransaction(input),
    deleteTransfer: (id) => deleteTransferTransaction(required(id, 'Transfer ID')),
    listVouchers, saveVoucher: (input) => saveVoucherTransaction(input), deleteVoucher, getVoucherType,
    listCheques, saveCheque, deleteCheque: (number) => deleteChequeTransaction(number),
    getChallanType: (number) => db.prepare('SELECT type FROM challans WHERE number=?').get(number)?.type ?? null,
    listUsers, getUserSession, saveUser, deleteUser, authenticate, createFirstUser, setCurrentUser, setAuditActor, auditEvents, dataDependencies,
    listPermissionPresets, savePermissionPreset, deletePermissionPreset, listAuditSnapshots,
    listDevices, registerDevice, getActiveDevice, revokeDevice,
    hasUsers: () => Boolean(db.prepare('SELECT 1 FROM users LIMIT 1').get()),
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const derived = crypto.pbkdf2Sync(password, salt, PASSWORD_HASH_ITERATIONS, 32, 'sha256')
  return `pbkdf2$${PASSWORD_HASH_ITERATIONS}$${salt.toString('base64')}$${derived.toString('base64')}`
}

function passwordNeedsRehash(stored) {
  if (typeof stored !== 'string' || !stored.startsWith('pbkdf2$')) return true
  const iterations = Number(stored.split('$')[1])
  return !Number.isSafeInteger(iterations) || iterations < PASSWORD_HASH_ITERATIONS
}

function verifyPassword(password, stored) {
  try {
    if (typeof stored === 'string' && stored.startsWith('pbkdf2$')) {
      const [, iterations, salt, expected] = stored.split('$')
      const work = Number(iterations)
      const saltBytes = Buffer.from(salt, 'base64')
      const expectedBytes = Buffer.from(expected, 'base64')
      if (!Number.isSafeInteger(work) || work < 1 || work > 2_000_000 || saltBytes.length < 16 || expectedBytes.length !== 32) return false
      const hash = crypto.pbkdf2Sync(password, saltBytes, work, 32, 'sha256')
      return crypto.timingSafeEqual(hash, expectedBytes)
    }
    if (typeof stored !== 'string' || !/^[a-f0-9]{64}$/i.test(stored)) return false
    const legacy = crypto.createHash('sha256').update(password).digest('hex')
    return crypto.timingSafeEqual(Buffer.from(legacy), Buffer.from(stored))
  } catch { return false }
}

function normalizePermissions(values) {
  const aliases = {
    Home: 'Overview',
    'Chart of Account': 'Chart of Accounts', Bank: 'Banks', 'Purchase Challan': 'Purchase Challans', 'Sale Challan': 'Sale Challans',
    Reports: 'Reports',
    'Cheque Register': 'Cheque Register', 'User Rights': 'User Rights', 'Audit Log': 'Audit Log',
  }
  const permissions = new Set(values.map((permission) => aliases[permission] || permission))
  permissions.delete('Stock Types')
  permissions.add('Overview')
  permissions.add('Manual')
  if (permissions.has('User Rights')) {
    permissions.add('Company Profile')
    permissions.add('Database Tools')
  }
  if (permissions.has('User Rights')) {
    permissions.add('Locations')
    permissions.add('Item Opening Balances')
    permissions.add('Transfer')
    permissions.add('Journal Voucher')
    permissions.add('Payment / Receipt')
  }
  return [...permissions]
}

function normalizeMacAddress(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  const compact = raw.replace(/[:-]/g, '').toUpperCase()
  if (!/^[0-9A-F]{12}$/.test(compact) || /^0{12}$/.test(compact) || /^F{12}$/.test(compact)) {
    throw new Error('Enter a valid MAC address, such as 00:1A:2B:3C:4D:5E')
  }
  return compact.match(/.{2}/g).join(':')
}

function required(value, label) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(`${label} is required`)
  return text
}

function positive(value, label) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be greater than zero`)
  return number
}

function nonNegative(value, label) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} cannot be negative`)
  return number
}

function validAdditionalRatePercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < -100) {
    throw new Error('Additional rate percent cannot be less than -100')
  }
  return number
}

function validDiscountPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw new Error('Discount percent must be between 0 and 100')
  }
  return number
}

module.exports = { openOfficeDatabase, validateDatabaseFile, replaceDatabaseFileAtomically }
