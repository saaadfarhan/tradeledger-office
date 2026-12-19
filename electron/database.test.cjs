const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const Database = require('better-sqlite3')
const { openOfficeDatabase } = require('./database.cjs')

test('account codes follow the numeric hierarchy', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-account-codes-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  store.saveAccount({ description: 'Cash and banks', parentCode: '1' })
  store.saveAccount({ description: 'Cash', parentCode: '11' })
  const accounts = store.listAccounts()
  assert.ok(accounts.some((account) => account.code === '11' && account.description === 'Cash and banks'))
  assert.ok(accounts.some((account) => account.code === '1101' && account.description === 'Cash'))
})

test('legacy four-digit account codes keep their parent hierarchy', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-legacy-account-codes-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  store.saveAccount({ code: '1000', description: 'Assets' })
  store.saveAccount({ code: '1100', description: 'Cash', parentCode: '1000' })
  store.saveAccount({ code: '1200', description: 'Bank', parentCode: '1000' })

  assert.equal(store.saveAccount({ description: 'Receivable', parentCode: '1000' }).code, '1300')
  assert.equal(store.saveAccount({ description: 'Petty Cash', parentCode: '1100' }).code, '1101')
})

test('stale account edits merge separate fields and reject overlapping changes', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-conflict-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  const original = { code: 'CASH', description: 'Cash', parentCode: null, openingBalance: 0 }
  store.saveAccount(original)
  store.saveAccount({ ...original, description: 'Cash account', __baseline: original })
  store.saveAccount({ ...original, openingBalance: 100, __baseline: original })
  assert.deepEqual(store.listAccounts().find((account) => account.code === 'CASH'), {
    ...original, description: 'Cash account', openingBalance: 100,
    openingBalanceSide: 'DEBIT', phoneNo: '', ntnNumber: '', mobileNo: '',
    gstNo: '', address: '', bankName: '', bankBranch: '', closingBalance: 100,
    systemManaged: 0,
  })
  assert.throws(
    () => store.saveAccount({ ...original, description: 'Petty cash', __baseline: original }),
    /newer changes from another user.*description/i,
  )
})

test('stale challan, voucher, and cheque edits preserve separate fields and reject conflicts', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-transaction-conflict-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'PARTY', description: 'Party' })
  store.saveAccount({ code: 'CASH', description: 'Cash' })
  store.saveItem({ code: 'ITEM', description: 'Item', unit: 'each', purchaseRate: 2, saleRate: 3 })
  store.saveLocation('Main')
  store.saveAccount({ code: 'ASSETS', description: 'Assets' })
  store.saveAccount({ code: 'BANKS', description: 'BANKS', parentCode: 'ASSETS' })
  store.saveAccount({ code: 'BANK', description: 'Office Bank', parentCode: 'BANKS' })

  store.postChallan({ number: 'PUR-1', type: 'PURCHASE', date: '2026-10-20', party: 'PARTY', location: 'Main', lines: [{ itemCode: 'ITEM', quantity: 10 }] })
  const challanBaseline = store.listChallans()[0]
  store.updateChallan({ ...challanBaseline, date: '2026-10-21', lines: [{ itemCode: 'ITEM', quantity: 10 }], __baseline: challanBaseline })
  store.updateChallan({ ...challanBaseline, party: 'CASH', lines: [{ itemCode: 'ITEM', quantity: 10 }], __baseline: challanBaseline })
  assert.equal(store.listChallans()[0].date, '2026-10-21')
  assert.equal(store.listChallans()[0].party, 'CASH')
  assert.throws(() => store.updateChallan({ ...challanBaseline, date: '2026-10-22', lines: [{ itemCode: 'ITEM', quantity: 10 }], __baseline: challanBaseline }), /newer changes from another user.*date/i)

  store.saveVoucher({ number: 'VCH-1', date: '2026-10-20', type: 'VOUCHER', narration: 'Original', reference: '', lines: [{ accountCode: 'PARTY', debit: 10, credit: 0 }, { accountCode: 'CASH', debit: 0, credit: 10 }] })
  const voucherBaseline = store.listVouchers()[0]
  store.saveVoucher({ ...voucherBaseline, narration: 'Updated narration', update: true, __baseline: voucherBaseline })
  store.saveVoucher({ ...voucherBaseline, reference: 'REF-1', update: true, __baseline: voucherBaseline })
  assert.equal(store.listVouchers()[0].narration, 'Updated narration')
  assert.equal(store.listVouchers()[0].reference, 'REF-1')
  assert.throws(() => store.saveVoucher({ ...voucherBaseline, narration: 'Competing narration', update: true, __baseline: voucherBaseline }), /newer changes from another user.*narration/i)

  store.saveCheque({ number: 'CHQ-1', bankAccountCode: 'BANK', date: '2026-10-20', party: 'PARTY', amount: 100, status: 'PENDING', checkNumber: '001' })
  const chequeBaseline = store.listCheques()[0]
  store.saveCheque({ ...chequeBaseline, party: 'CASH', __baseline: chequeBaseline })
  store.saveCheque({ ...chequeBaseline, amount: 200, __baseline: chequeBaseline })
  assert.equal(store.listCheques()[0].party, 'CASH')
  assert.equal(store.listCheques()[0].amount, 200)
  assert.throws(() => store.saveCheque({ ...chequeBaseline, party: 'OTHER', __baseline: chequeBaseline }), /newer changes from another user.*party/i)
})

test('SQLite office store persists master data and posts stock atomically', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-'))
  const file = path.join(directory, 'office.sqlite')
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))

  const store = openOfficeDatabase(file)
  t.after(() => store.close())

  assert.equal(store.nextId('account'), 'ACC-00001')
  assert.equal(store.nextId('account'), 'ACC-00002', 'a reserved ID is not handed out twice')
  store.saveAccount({ code: 'ACC-00007', description: 'Existing imported account' })
  assert.equal(store.nextId('account'), 'ACC-00008', 'new IDs continue after imported matching IDs')
  assert.deepEqual(store.listLocations(), [], 'a clean database has no stock locations yet')

  store.saveAccount({ code: 'P-1', description: 'Party', openingBalance: 0 })
  store.saveAccount({ code: 'C-1', description: 'Customer', parentCode: 'P-1', openingBalance: 10 })
  assert.throws(() => store.saveAccount({ code: 'P-1', description: 'Party', parentCode: 'C-1', openingBalance: 0 }), /descendants/)
  store.saveItem({ code: 'I-1', description: 'Test item', unit: 'box', purchaseRate: 4, saleRate: 6 })
  store.saveLocation('Main')

  store.postChallan({ number: 'PUR-1', type: 'PURCHASE', date: '2026-10-19', party: 'C-1', location: 'Main', lines: [{ itemCode: 'I-1', quantity: 5 }] })
  assert.equal(store.getStock('I-1', 'Main'), 5)
  assert.throws(() => store.postChallan({ number: 'SAL-1', type: 'SALE', date: '2026-10-19', party: 'C-1', location: 'Main', lines: [{ itemCode: 'I-1', quantity: 6 }] }), /Insufficient stock/)
  assert.equal(store.listChallans().length, 1, 'failed sale must leave no challan header or lines')

  store.postChallan({ number: 'SAL-1', type: 'SALE', date: '2026-10-19', party: 'C-1', location: 'Main', lines: [{ itemCode: 'I-1', quantity: 2 }] })
  assert.equal(store.getStock('I-1', 'Main'), 3)
  assert.equal(store.getDashboard().stockedItems, 1)
  const overviewOnly = store.getDashboard(['Overview', 'Manual'])
  assert.equal(overviewOnly.counts.accounts, null, 'overview-only users do not receive account totals')
  assert.equal(overviewOnly.counts.purchasesToday, null, 'overview-only users do not receive purchase totals')
  assert.equal(overviewOnly.recent.length, 0, 'overview-only users do not receive challan details')
  assert.equal(overviewOnly.stockedItems, null, 'overview-only users do not receive stock totals')
  const salesView = store.getDashboard(['Overview', 'Sale Challans'])
  assert.ok(salesView.recent.every((row) => row.type === 'SALE'), 'sale operators only receive sale challans')
  assert.equal(store.listItems()[0].code, 'I-1')

  store.updateChallan({ number: 'PUR-1', type: 'PURCHASE', date: '2026-10-19', party: 'C-1', location: 'Main', lines: [{ itemCode: 'I-1', quantity: 4 }] })
  assert.equal(store.getStock('I-1', 'Main'), 2, 'purchase edit replaces its previous stock movement')
  assert.throws(() => store.updateChallan({ number: 'PUR-1', date: '2026-10-19', party: 'C-1', location: 'Main', lines: [{ itemCode: 'I-1', quantity: 1 }] }), /below zero stock/)
  assert.equal(store.getStock('I-1', 'Main'), 2, 'rejected update rolls back all partial changes')
  assert.equal(store.listChallans().find((row) => row.number === 'PUR-1').total, 16, 'rejected update preserves original document total')
  store.deleteChallan('SAL-1')
  assert.equal(store.getStock('I-1', 'Main'), 4, 'deleting a sale restores its stock movement')
  store.deleteChallan('PUR-1')
  assert.equal(store.getStock('I-1', 'Main'), 0, 'deleting a purchase with no dependent sales is allowed')
})

test('challan additional rate percent is measured above the base rate', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-rate-percent-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'P', description: 'Party' })
  store.saveItem({ code: 'I', description: 'Item', unit: 'pc', purchaseRate: 1, saleRate: 2 })
  store.saveLocation('Main')

  store.postChallan({
    number: 'P-1',
    type: 'PURCHASE',
    date: '2026-10-19',
    party: 'P',
    location: 'Main',
    lines: [{ itemCode: 'I', quantity: 1, rate: 100, additionalRatePercent: 10, amount: 110 }],
  })
  let purchase = store.listChallans().find((challan) => challan.number === 'P-1')
  assert.equal(purchase.lines[0].purchaseRate, 110)
  assert.equal(purchase.lines[0].additionalRatePercent, 10)

  store.updateChallan({
    ...purchase,
    lines: [{ itemCode: 'I', quantity: 1, rate: 100, additionalRatePercent: -10, amount: 90 }],
    __baseline: purchase,
  })
  purchase = store.listChallans().find((challan) => challan.number === 'P-1')
  assert.equal(purchase.lines[0].purchaseRate, 90)
  assert.equal(purchase.lines[0].additionalRatePercent, -10)
  assert.equal(purchase.lines[0].discountPercent, 10)
  assert.equal(purchase.lines[0].discountAmount, 10)

  const discountedPurchase = store.postChallan({
    number: 'P-2',
    type: 'PURCHASE',
    date: '2026-10-19',
    party: 'P',
    location: 'Main',
    lines: [{
      itemCode: 'I',
      quantity: 2,
      rate: 100,
      additionalRatePercent: -10,
      discountPercent: 10,
      discountAmount: 20,
    }],
  })
  assert.equal(discountedPurchase.total, 180)
  assert.equal(discountedPurchase.lines[0].purchaseRate, 90)
  assert.equal(discountedPurchase.lines[0].discountPercent, 10)
  assert.equal(discountedPurchase.lines[0].discountAmount, 20)

  assert.throws(() => store.postChallan({
    number: 'BAD-DISCOUNT',
    type: 'PURCHASE',
    date: '2026-10-19',
    party: 'P',
    location: 'Main',
    lines: [{ itemCode: 'I', quantity: 1, rate: 100, discountPercent: 101 }],
  }), /between 0 and 100/)

  const sale = store.postChallan({
    number: 'S-1',
    type: 'SALE',
    date: '2026-10-19',
    party: 'P',
    location: 'Main',
    lines: [{ itemCode: 'I', quantity: 1, rate: 200, additionalRatePercent: 10, amount: 220 }],
  })
  assert.equal(sale.lines[0].saleRate, 220)
  assert.equal(sale.lines[0].additionalRatePercent, 10)
  assert.equal(sale.lines[0].discountPercent, 0)
})

test('saved item units can be managed and challan lines keep their unit', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-units-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'P', description: 'Party' })
  store.saveLocation('Main')

  assert.deepEqual(store.saveItemAttribute({ kind: 'unit', value: 'Carton' }).units, ['Carton'])
  store.saveItem({ code: 'I', description: 'Item', unit: 'Carton', purchaseRate: 2, saleRate: 3 })
  store.postChallan({ number: 'P-1', type: 'PURCHASE', date: '2026-10-19', party: 'P', location: 'Main', lines: [{ itemCode: 'I', quantity: 1 }] })
  store.postChallan({ number: 'S-1', type: 'SALE', date: '2026-10-19', party: 'P', location: 'Main', lines: [{ itemCode: 'I', quantity: 1, unit: 'Pack' }] })
  assert.equal(store.listChallans()[0].lines[0].unit, 'Pack')
  assert.throws(() => store.deleteItemUnit('Carton'), /Change this unit on items/)

  assert.ok(store.renameItemUnit('Carton', 'Case').units.includes('Case'))
  assert.equal(store.listItems()[0].unit, 'Case')
  store.saveItem({ code: 'I', description: 'Item', unit: 'Pack', purchaseRate: 2, saleRate: 3 })
  assert.ok(!store.deleteItemUnit('Case').units.includes('Case'))
})

test('SQLite store refuses purchase deletion that would make remaining stock negative', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-stock-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'P', description: 'Party' })
  store.saveItem({ code: 'I', description: 'Item', unit: 'pc', purchaseRate: 1, saleRate: 2 })
  store.saveLocation('Main')
  store.postChallan({ number: 'P-1', type: 'PURCHASE', date: '2026-10-19', party: 'P', location: 'Main', lines: [{ itemCode: 'I', quantity: 2 }] })
  store.postChallan({ number: 'S-1', type: 'SALE', date: '2026-10-19', party: 'P', location: 'Main', lines: [{ itemCode: 'I', quantity: 1 }] })
  assert.throws(() => store.deleteChallan('P-1'), /later sales would leave/)
  assert.equal(store.getStock('I', 'Main'), 1)
  assert.equal(store.listChallans().length, 2)
})

test('SQLite store rejects impossible dates and protects referenced parent accounts', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'P', description: 'Parent' })
  store.saveAccount({ code: 'C', description: 'Child', parentCode: 'P' })
  store.saveLocation('Main')
  assert.throws(() => store.deleteAccount('P'), /child accounts/)
  assert.throws(() => store.postChallan({ number: 'BAD', type: 'PURCHASE', date: '2026-02-31', party: 'C', location: 'Main', lines: [{ itemCode: 'missing', quantity: 1 }] }), /real date/)
})

test('company profile persists, validates required name, and is available for first-run onboarding', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-company-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  assert.equal(store.hasCompanyProfile(), false)
  assert.deepEqual(store.getCompanyProfile(), { name: '', address: '', phone: '', fiscalYear: '', logoPath: '' })
  assert.throws(() => store.saveCompanyProfile({ name: '  ' }), /Company name is required/)
  const profile = store.saveCompanyProfile({ name: 'Northwind Traders', address: '1 Market Road', phone: '555-0100', fiscalYear: '2026–2027', logoPath: '' })
  assert.deepEqual(store.getCompanyProfile(), profile)
  assert.equal(store.hasCompanyProfile(), true)
  assert.equal(store.auditEvents()[0].action, 'COMPANY_PROFILE_SAVE')
  store.saveCompanyProfile({ ...profile, phone: '555-0101' })
  assert.equal(store.getCompanyProfile().phone, '555-0101')
  assert.equal(store.auditEvents()[0].action, 'COMPANY_PROFILE_UPDATE')
})

test('database tools create a restorable backup, portable export, and integrity report', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-tools-'))
  const source = path.join(directory, 'office.sqlite')
  const backup = path.join(directory, 'backup.sqlite')
  const store = openOfficeDatabase(source)
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  store.saveAccount({ code: 'CASH', description: 'Cash in Hand' })
  store.createFirstUser({ username: 'admin', password: 'test-password' })
  const report = store.verifyDatabase()
  assert.equal(report.ok, true)
  assert.ok(report.tableCounts.accounts >= 1)

  const exported = store.exportData()
  assert.equal(exported.format, 'purchase-sale-office-data')
  assert.ok(exported.data.accounts.some((account) => account.code === 'CASH'))
  assert.equal(JSON.stringify(exported).includes('password_hash'), false, 'business export must not contain credential hashes')

  const result = await store.backupTo(backup)
  assert.equal(result.fileName, 'backup.sqlite')
  assert.ok(result.bytes > 0)
  const restored = new Database(backup, { readonly: true })
  assert.equal(restored.prepare('SELECT description FROM accounts WHERE code=?').get('CASH').description, 'Cash in Hand')
  assert.equal(restored.pragma('integrity_check')[0].integrity_check, 'ok')
  restored.close()
})

test('integrity verification reports opening debit-credit difference without failing verification', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-opening-integrity-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'DEBIT', description: 'Debit opening', openingBalance: 100, openingBalanceSide: 'DEBIT' })
  store.saveAccount({ code: 'CREDIT', description: 'Credit opening', openingBalance: 60, openingBalanceSide: 'CREDIT' })
  const result = store.verifyDatabase()
  assert.equal(result.ok, true)
  assert.deepEqual(result.openingBalanceCheck, { debits: 100, credits: 60, difference: 40 })
})

test('challan line amount mismatches are audit warnings and retain the saved amount', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-challan-amount-warning-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'PARTY', description: 'Party' })
  store.saveItem({ code: 'ITEM', description: 'Item', unit: 'each', purchaseRate: 10, saleRate: 12 })
  store.saveLocation('Main')
  store.postChallan({ number: 'PUR-1', type: 'PURCHASE', date: '2026-11-20', party: 'PARTY', location: 'Main', lines: [{ itemCode: 'ITEM', quantity: 2, rate: 10, discountAmount: 2, amount: 15 }] })
  assert.equal(store.listChallans()[0].lines[0].amount, 15)
  const original = store.listChallans()[0]
  store.updateChallan({ ...original, lines: [{ itemCode: 'ITEM', quantity: 2, rate: 10, discountAmount: 2, amount: 16 }], __baseline: original })
  assert.equal(store.listChallans()[0].lines[0].amount, 16)
  const warnings = store.auditEvents().filter((event) => event.action === 'CHALLAN_AMOUNT_WARNING')
  assert.equal(warnings.length, 2)
  assert.match(warnings[0].details, /PUR-1.*applied 16.*expected 18/)
  assert.match(warnings[1].details, /PUR-1.*applied 15.*expected 18/)
})

test('opening stock and paired location transfers persist with safe validation', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-inventory-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'P', description: 'Party' })
  store.saveItem({ code: 'I', description: 'Inventory item', unit: 'box', purchaseRate: 12, saleRate: 15 })
  store.saveLocation('Main')
  store.saveLocation('Shop')

  assert.deepEqual(store.addOpeningBalance({
    itemCode: 'I',
    location: 'Main',
    quantity: 8,
  }), { itemCode: 'I', location: 'Main', quantity: 8, rate: 12, amount: 96 })
  assert.equal(store.listItems()[0].brand, undefined)
  assert.equal(store.listItems()[0].category, undefined)
  assert.equal(store.listOpeningBalances().length, 1)
  assert.equal(store.getStock('I', 'Main'), 8)
  assert.throws(() => store.addOpeningBalance({ itemCode: 'I', location: 'Main', quantity: 0 }), /greater than zero/)

  const transfer = store.transferStock({ itemCode: 'I', fromLocation: 'Main', toLocation: 'Shop', quantity: 3 })
  assert.equal(transfer.transferId, 'TRF-00001')
  assert.equal(store.getStock('I', 'Main'), 5)
  assert.equal(store.getStock('I', 'Shop'), 3)
  store.transferStock({ itemCode: 'I', fromLocation: 'Main', toLocation: 'Shop', quantity: 6 })
  assert.equal(store.getStock('I', 'Main'), -1, 'transfers may record negative source stock')
  assert.throws(() => store.transferStock({ itemCode: 'I', fromLocation: 'Main', toLocation: 'Main', quantity: 1 }), /must differ/)
  const transfers = store.listStockMovements().filter((movement) => movement.document === transfer.transferId)
  assert.equal(transfers.length, 2, 'transfer creates a matching outbound and inbound movement')
  assert.equal(transfers.reduce((sum, movement) => sum + movement.quantity, 0), 0, 'transfer preserves total stock')

})

test('locations can be renamed and opening balances can be edited or deleted safely', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-opening-edit-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveItem({ code: 'I', description: 'Inventory item', unit: 'box', purchaseRate: 12, saleRate: 15 })
  store.saveLocation('Main')
  store.saveLocation('Shop')

  store.addOpeningBalance({
    itemCode: 'I',
    location: 'Main',
    quantity: 8,
    date: '2026-11-14',
    rate: 13,
  })
  const opening = store.listOpeningBalances()[0]
  store.updateOpeningBalance({
    id: opening.id,
    itemCode: 'I',
    location: 'Main',
    quantity: 8,
    date: '2026-11-13',
    rate: 14,
  })
  assert.deepEqual(store.listOpeningBalances()[0], {
    id: opening.id,
    date: '2026-11-13',
    document: 'OPENING',
    itemCode: 'I',
    itemDescription: 'Inventory item',
    location: 'Main',
    quantity: 8,
    rate: 14,
    amount: 112,
  })

  store.transferStock({ itemCode: 'I', fromLocation: 'Main', toLocation: 'Shop', quantity: 6 })
  assert.doesNotThrow(() => store.updateOpeningBalance({
    id: opening.id,
    itemCode: 'I',
    location: 'Main',
    quantity: 8,
    date: '2026-11-13',
    rate: 14,
  }))
  assert.throws(() => store.updateOpeningBalance({
    id: opening.id,
    itemCode: 'I',
    location: 'Main',
    quantity: 5,
    date: '2026-11-13',
    rate: 14,
  }), /downstream stock activity/)
  assert.throws(() => store.deleteOpeningBalance(opening.id), /downstream stock activity/)

  assert.equal(store.saveLocation({ name: 'Warehouse', originalName: 'Main' }), 'Warehouse')
  assert.equal(store.getStock('I', 'Warehouse'), 2)
  assert.equal(store.listOpeningBalances()[0].location, 'Warehouse')
  assert.ok(store.listStockMovements().some((movement) => movement.type === 'TRANSFER OUT' && movement.location === 'Warehouse'))
  assert.throws(() => store.saveLocation({ name: 'Shop', originalName: 'Warehouse' }), /already exists/)

  const removable = store.addOpeningBalance({
    itemCode: 'I',
    location: 'Shop',
    quantity: 1,
  })
  const removableId = store.listOpeningBalances()[0].id
  assert.deepEqual(removable, { itemCode: 'I', location: 'Shop', quantity: 1, rate: 12, amount: 12 })
  store.deleteOpeningBalance(removableId)
  assert.equal(store.getStock('I', 'Shop'), 6)
})

test('SQLite voucher workflows validate balance, update atomically, and retain entry type', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-voucher-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'CASH', description: 'Cash in Hand' })
  store.saveAccount({ code: 'PARTY', description: 'Party' })
  assert.equal(store.nextId('voucher'), 'VCH-00001')
  const voucher = { number: 'VCH-00001', date: '2026-10-19', type: 'PAYMENT', narration: 'Office payment', reference: 'PV-1', lines: [{ accountCode: 'PARTY', debit: 25, credit: 0 }, { accountCode: 'CASH', debit: 0, credit: 25 }] }
  assert.throws(() => store.saveVoucher({ ...voucher, lines: [{ accountCode: 'PARTY', debit: 25, credit: 0 }, { accountCode: 'CASH', debit: 0, credit: 20 }] }), /must balance/)
  assert.equal(store.listVouchers().length, 0, 'invalid posting leaves no header behind')
  store.saveVoucher(voucher)
  assert.equal(store.getVoucherType(voucher.number), 'PAYMENT')
  assert.equal(store.listVouchers(['PAYMENT']).length, 1)
  assert.equal(store.listVouchers(['RECEIPT']).length, 0)
  assert.throws(() => store.saveVoucher({ ...voucher, type: 'RECEIPT', update: true }), /cannot be changed/)
  store.saveVoucher({ ...voucher, narration: 'Updated payment', lines: [{ accountCode: 'PARTY', debit: 30, credit: 0 }, { accountCode: 'CASH', debit: 0, credit: 30 }], update: true })
  assert.equal(store.listVouchers()[0].lines[0].debit, 30)
  store.deleteVoucher(voucher.number)
  assert.equal(store.listVouchers().length, 0)
})

test('SQLite upgrade preserves Java-era vouchers without the Electron voucher type column', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-voucher-upgrade-'))
  const file = path.join(directory, 'office.sqlite')
  const legacy = new Database(file)
  legacy.exec('CREATE TABLE vouchers (number TEXT PRIMARY KEY, date TEXT NOT NULL, narration TEXT, reference TEXT)')
  legacy.prepare('INSERT INTO vouchers(number,date,narration,reference) VALUES (?,?,?,?)').run('VCH-00012', '2026-10-19', 'Legacy Java voucher', 'REF-12')
  legacy.close()
  const store = openOfficeDatabase(file)
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  assert.equal(store.listVouchers()[0].type, 'VOUCHER')
  assert.equal(store.listVouchers()[0].narration, 'Legacy Java voucher')
  assert.equal(store.nextId('voucher'), 'VCH-00013')
})

test('database upgrade removes legacy stock types while preserving catalog items', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-stock-type-upgrade-'))
  const file = path.join(directory, 'office.sqlite')
  const legacy = new Database(file)
  legacy.exec(`
    CREATE TABLE items (code TEXT PRIMARY KEY, description TEXT NOT NULL, unit TEXT NOT NULL,
      sale_rate NUMERIC NOT NULL, purchase_rate NUMERIC NOT NULL, stock_type TEXT NOT NULL);
    CREATE TABLE stock_types (code TEXT PRIMARY KEY, description TEXT NOT NULL);
    INSERT INTO items VALUES ('ITEM-1', 'Preserved item', 'box', 20, 10, 'REG');
    INSERT INTO stock_types VALUES ('REG', 'Regular');
  `)
  legacy.close()
  const store = openOfficeDatabase(file)
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  const columns = new Database(file, { readonly: true })
  assert.equal(columns.pragma('table_info(items)').some((column) => column.name === 'stock_type'), false)
  assert.equal(columns.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_types'").get(), undefined)
  columns.close()
  assert.equal(store.listItems()[0].code, 'ITEM-1')
  assert.equal(store.listItems()[0].description, 'Preserved item')
  assert.equal('stockType' in store.listItems()[0], false)
})

test('opening an old-schema database twice preserves existing item brand and category values', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-item-attributes-upgrade-'))
  const file = path.join(directory, 'office.sqlite')
  const legacy = new Database(file)
  legacy.exec(`CREATE TABLE items (
    code TEXT PRIMARY KEY, description TEXT NOT NULL, unit TEXT NOT NULL,
    sale_rate NUMERIC NOT NULL, purchase_rate NUMERIC NOT NULL,
    brand TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO items VALUES ('ITEM-1', 'Saved item', 'box', 20, 10, 'Existing brand', 'Existing category');
  INSERT INTO items VALUES ('ITEM-2', 'Blank metadata', 'box', 30, 15, '', '');`)
  legacy.close()
  const firstOpen = openOfficeDatabase(file)
  firstOpen.close()
  const firstCheck = new Database(file, { readonly: true })
  const afterFirst = firstCheck.prepare('SELECT code, brand, category FROM items ORDER BY code').all()
  firstCheck.close()
  const secondOpen = openOfficeDatabase(file)
  secondOpen.close()
  const check = new Database(file, { readonly: true })
  t.after(() => { check.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  const afterSecond = check.prepare('SELECT code, brand, category FROM items ORDER BY code').all()
  assert.deepEqual(afterFirst, [
    { code: 'ITEM-1', brand: 'Existing brand', category: 'Existing category' },
    { code: 'ITEM-2', brand: '', category: '' },
  ])
  assert.deepEqual(afterSecond, afterFirst)
  assert.equal(check.prepare("SELECT COUNT(*) AS count FROM item_brands WHERE name='Unbranded'").get().count, 0)
  assert.equal(check.prepare("SELECT COUNT(*) AS count FROM item_categories WHERE name='Uncategorized'").get().count, 0)
})

test('local user setup, sign-in, page rights and audit actors persist', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-users-'))
  const store = openOfficeDatabase(path.join(directory, 'office.sqlite'))
  t.after(() => { store.close(); fs.rmSync(directory, { recursive: true, force: true }) })

  assert.equal(store.hasUsers(), false)
  assert.throws(() => store.createFirstUser({ username: 'admin', password: 'short' }), /8 characters/)
  const admin = store.createFirstUser({ username: 'admin', password: 'correct horse battery staple' })
  assert.equal(store.hasUsers(), true)
  assert.ok(admin.permissions.includes('Reports'))
  assert.ok(admin.permissions.includes('Company Profile'))
  assert.ok(admin.permissions.includes('Database Tools'))
  assert.throws(() => store.createFirstUser({ username: 'another', password: 'correct horse battery staple' }), /already exists/)
  assert.throws(() => store.authenticate('admin', 'wrong password'), /incorrect/)
  assert.deepEqual(store.authenticate('admin', 'correct horse battery staple'), admin)

  store.saveUser({ username: 'clerk', password: 'another secure password', permissions: ['Purchase Challans'] })
  assert.deepEqual(store.listUsers().find((user) => user.username === 'clerk').permissions.sort(), ['Manual', 'Overview', 'Purchase Challans'].sort())
  store.saveUser({ username: 'profile-only', password: 'another secure password', permissions: ['Overview', 'Manual', 'Items', 'Company Profile'] })
  assert.equal(store.listUsers().find((user) => user.username === 'profile-only').permissions.includes('Company Profile'), false, 'company editing is inherited from administrator access only')
  assert.throws(() => store.saveUser({ username: 'admin', password: '', permissions: ['Overview', 'Manual', 'Chart of Accounts'] }), /At least one user must retain User Rights/)
  store.setCurrentUser('clerk')
  assert.throws(() => store.saveUser({ username: 'profile-only', password: '', permissions: ['Items', 'Reports'] }), /Only an administrator can manage user accounts/)
  assert.throws(() => store.saveUser({ username: 'clerk', password: '', permissions: ['Purchase Challans', 'Reports'] }), /Only an administrator can manage user accounts/)
  assert.throws(() => store.saveUser({ username: 'clerk', password: '', permissions: ['Reports'] }), /Only an administrator can manage user accounts/)
  assert.throws(() => store.saveUser({ username: 'clerk', password: '', permissions: ['Purchase Challans'] }), /Only an administrator can manage user accounts/)
  assert.throws(() => store.deleteUser('profile-only'), /Only an administrator can manage user accounts/)
  store.setCurrentUser('admin')
  store.saveUser({ username: 'manager', password: 'another secure password', permissions: ['User Rights'] })
  store.setCurrentUser('manager')
  const repairedManager = store.saveUser({ username: 'manager', password: '', permissions: ['User Rights', 'Reports'] })
  assert.ok(repairedManager.permissions.includes('Reports'), 'a user-rights administrator may grant themselves missing access')
  store.setCurrentUser('clerk')
  store.saveAccount({ code: 'A-1', description: 'Recorded by clerk' })
  assert.equal(store.auditEvents()[0].username, 'clerk')
  assert.throws(() => store.deleteUser('clerk'), /signed-in user/)
  store.setCurrentUser('manager')
  store.deleteUser('clerk')
  assert.equal(store.listUsers().some((user) => user.username === 'clerk'), false)
})

test('updates and deletes preserve before/after JSON snapshots for ledgers and stock', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'purchase-sale-audit-snapshots-'))
  const file = path.join(directory, 'office.sqlite')
  const store = openOfficeDatabase(file)
  const db = new Database(file)
  t.after(() => { db.close(); store.close(); fs.rmSync(directory, { recursive: true, force: true }) })
  store.saveAccount({ code: 'PARTY', description: 'Party' })
  store.saveAccount({ code: 'CASH', description: 'Cash' })
  store.saveLocation('Main')
  store.saveAccount({ code: 'ASSETS', description: 'Assets' })
  store.saveAccount({ code: 'BANKS', description: 'BANKS', parentCode: 'ASSETS' })
  store.saveAccount({ code: 'BANK', description: 'Office Bank', parentCode: 'BANKS' })
  store.saveItem({ code: 'ITEM', description: 'Item', unit: 'each', purchaseRate: 2, saleRate: 3 })
  store.setAuditActor('operator')

  store.saveAccount({ code: 'PARTY', description: 'Updated party' })
  store.saveItem({ code: 'ITEM', description: 'Updated item', unit: 'each', purchaseRate: 2, saleRate: 3 })
  store.addOpeningBalance({ itemCode: 'ITEM', location: 'Main', quantity: 5, rate: 2 })
  const opening = store.listOpeningBalances()[0]
  store.updateOpeningBalance({ id: opening.id, itemCode: 'ITEM', location: 'Main', quantity: 5, rate: 3, date: opening.date })
  store.deleteOpeningBalance(opening.id)
  store.saveVoucher({ number: 'VCH-1', date: '2026-11-01', type: 'VOUCHER', lines: [{ accountCode: 'PARTY', debit: 5, credit: 0 }, { accountCode: 'CASH', debit: 0, credit: 5 }] })
  const voucher = store.listVouchers()[0]
  store.saveVoucher({ ...voucher, narration: 'Updated', update: true })
  store.deleteVoucher('VCH-1')
  store.postChallan({ number: 'PUR-1', type: 'PURCHASE', date: '2026-11-01', party: 'PARTY', location: 'Main', lines: [{ itemCode: 'ITEM', quantity: 2 }] })
  const challan = store.listChallans()[0]
  store.updateChallan({ ...challan, description: 'Updated', __baseline: challan })
  store.deleteChallan('PUR-1')
  store.saveCheque({ number: 'CHQ-1', bankAccountCode: 'BANK', date: '2026-11-01', party: 'PARTY', amount: 5, status: 'PENDING' })
  store.saveCheque({ ...store.listCheques()[0], amount: 6 })
  store.deleteCheque('CHQ-1')
  store.saveItem({ code: 'UNUSED', description: 'Unused', unit: 'each', purchaseRate: 1, saleRate: 1 })
  store.deleteItem('UNUSED')
  store.deleteAccount('CASH')

  const snapshots = store.listAuditSnapshots()
  const hasSnapshot = (type, action) => snapshots.some((row) => row.entityType === type && row.action === action && row.before && (action === 'DELETE' ? row.after === null : row.after))
  for (const type of ['accounts', 'items', 'vouchers', 'voucher_lines', 'challans', 'challan_lines', 'cheques', 'stock_movements']) {
    assert.ok(hasSnapshot(type, 'UPDATE') || hasSnapshot(type, 'DELETE'), `expected a before/after snapshot for ${type}`)
  }
  assert.ok(snapshots.some((row) => row.entityType === 'accounts' && row.action === 'UPDATE' && row.before.description === 'Party' && row.after.description === 'Updated party'))
  assert.ok(snapshots.some((row) => row.entityType === 'items' && row.action === 'DELETE' && row.before.code === 'UNUSED' && row.after === null))
  assert.ok(snapshots.every((row) => row.username === 'operator'))
})
