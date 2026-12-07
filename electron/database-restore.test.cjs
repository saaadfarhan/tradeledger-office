const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const Database = require('better-sqlite3')
const { openOfficeDatabase, replaceDatabaseFileAtomically, validateDatabaseFile } = require('./database.cjs')

function createDatabase(file, accountCode) {
  const store = openOfficeDatabase(file)
  store.saveAccount({ code: accountCode, description: accountCode })
  store.close()
}

test('restore atomically replaces the active database with a validated SQLite file', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeledger-restore-success-'))
  const active = path.join(directory, 'active.sqlite')
  const selected = path.join(directory, 'selected.sqlite')
  createDatabase(active, 'OLD')
  createDatabase(selected, 'NEW')
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))

  assert.equal(validateDatabaseFile(selected).version, 1)
  assert.deepEqual(replaceDatabaseFileAtomically(active, selected), { schemaVersion: 1 })
  const db = new Database(active, { readonly: true })
  assert.equal(db.prepare('SELECT description FROM accounts WHERE code=?').get('NEW').description, 'NEW')
  assert.equal(db.prepare('SELECT 1 FROM accounts WHERE code=?').get('OLD'), undefined)
  db.close()
})

test('restore rejects a corrupted candidate and leaves the active database unchanged', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeledger-restore-corrupt-'))
  const active = path.join(directory, 'active.sqlite')
  const selected = path.join(directory, 'corrupt.sqlite')
  createDatabase(active, 'OLD')
  fs.writeFileSync(selected, 'not a SQLite database')
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))

  assert.throws(() => replaceDatabaseFileAtomically(active, selected), /SQLite|database/i)
  const db = new Database(active, { readonly: true })
  assert.equal(db.prepare('SELECT 1 FROM accounts WHERE code=?').get('OLD') !== undefined, true)
  db.close()
})

test('restore rolls back the active file if validation after replacement fails', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tradeledger-restore-rollback-'))
  const active = path.join(directory, 'active.sqlite')
  const selected = path.join(directory, 'selected.sqlite')
  createDatabase(active, 'OLD')
  createDatabase(selected, 'NEW')
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))

  assert.throws(() => replaceDatabaseFileAtomically(active, selected, () => { throw new Error('injected post-swap failure') }), /injected post-swap failure/)
  const db = new Database(active, { readonly: true })
  assert.equal(db.prepare('SELECT 1 FROM accounts WHERE code=?').get('OLD') !== undefined, true)
  assert.equal(db.prepare('SELECT 1 FROM accounts WHERE code=?').get('NEW'), undefined)
  db.close()
})
