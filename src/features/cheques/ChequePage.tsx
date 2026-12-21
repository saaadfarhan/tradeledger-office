import { officeBridge } from "@/api/officeBridge";
import { useEffect, useState } from 'react'
import { Mdl2Icon } from '@/components/ui/mdl2-icon'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Account, Cheque } from '@/types'
import { bankAccounts } from '@/lib/account-hierarchy'
import { DatePicker } from '@/components/forms/DatePicker'
import { FormSectionHeading } from '@/components/forms/FormSectionHeading'
import { formatDate, formatMoney as money } from '@/lib/formatters'
import { todayIsoDate as today } from '@/lib/formatters'
import { FormSelect, Field, PakistaniNumberInput, PersistentSelectField } from '@/components/forms/Fields'
import { PageHeader } from '@/components/layout/PageHeader'
import { Checkbox } from '@/components/ui/checkbox'
import { BulkDeleteDialog, TableSelectionToolbar, toggleRowSelectionFromClick, useRowSelection, useTableActionShortcuts } from '@/components/tables/RowSelection'

const HIDDEN_BANK_NAMES_KEY = 'tradeledger.cheque.hidden-bank-names'
const HIDDEN_BANK_BRANCHES_KEY = 'tradeledger.cheque.hidden-bank-branches'

function readHiddenOptions(key: string): string[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

export function ChequePage({ rows, accounts, onSave, onDelete }: { rows: Cheque[]; accounts: Account[]; onSave: (value: Cheque & { __baseline?: Partial<Cheque> }) => Promise<void>; onDelete: (number: string) => Promise<void> }) {
  const [number, setNumber] = useState(''); const [bankName, setBankName] = useState(''); const [bankBranch, setBankBranch] = useState(''); const [bankAccountNumber, setBankAccountNumber] = useState(''); const [date, setDate] = useState(today()); const [party, setParty] = useState(''); const [amount, setAmount] = useState(''); const [status, setStatus] = useState(''); const [checkNumber, setCheckNumber] = useState(''); const [direction, setDirection] = useState<'' | 'PAYMENT' | 'RECEIPT'>(''); const [clearedDate, setClearedDate] = useState(today()); const [saving, setSaving] = useState(false); const [reservingNumber, setReservingNumber] = useState(false); const [editorOpen, setEditorOpen] = useState(false); const [editing, setEditing] = useState(false); const [baseline, setBaseline] = useState<Cheque | null>(null); const [deleteNumbers, setDeleteNumbers] = useState<string[]>([])
  const [accountOverrides, setAccountOverrides] = useState<Account[]>([])
  const [hiddenBankNames, setHiddenBankNames] = useState<string[]>(() => readHiddenOptions(HIDDEN_BANK_NAMES_KEY))
  const [hiddenBankBranches, setHiddenBankBranches] = useState<string[]>(() => readHiddenOptions(HIDDEN_BANK_BRANCHES_KEY))
  useEffect(() => setAccountOverrides([]), [accounts])
  const currentAccounts = accounts.map((account) => accountOverrides.find((override) => override.code === account.code) ?? account)
  const chequeBankAccounts = bankAccounts(currentAccounts)
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(rows.map((row) => row.number));
  useEffect(() => { if (!editorOpen) return; const frame = window.requestAnimationFrame(() => document.getElementById('cheque-party')?.focus()); return () => window.cancelAnimationFrame(frame) }, [editorOpen])
  const partyRoot = accounts.find((account) => account.description.trim().toLowerCase() === 'party')
  async function beginCreate() {
    setReservingNumber(true)
    try { setNumber(await officeBridge.ids.next('cheque')); setDate(today()); setParty(''); setAmount(''); setStatus('PENDING'); setCheckNumber(''); setDirection(''); setBankName(''); setBankBranch(''); setBankAccountNumber(''); setClearedDate(today()); setEditing(false); setBaseline(null); setEditorOpen(true) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not prepare a new cheque') }
    finally { setReservingNumber(false) }
  }
  const partyCodes = new Set<string>()
  if (partyRoot) { partyCodes.add(partyRoot.code); let changed = true; while (changed) { changed = false; for (const account of accounts) if (account.parentCode && partyCodes.has(account.parentCode) && !partyCodes.has(account.code)) { partyCodes.add(account.code); changed = true } } }
  const partyChoices = accounts.filter((account) => !account.systemManaged && ((partyRoot ? account.code !== partyRoot.code && partyCodes.has(account.code) : false) || account.description.trim().toLowerCase() === 'cash in hand'))
  const chequeTotals = rows.reduce((totals, row) => {
    totals.count += 1;
    totals.amount += row.amount;
    if (row.status === 'PENDING') { totals.pendingCount += 1; totals.pendingAmount += row.amount; }
    if (row.status === 'CLEARED') totals.clearedCount += 1;
    if (row.status === 'BOUNCED') totals.bouncedCount += 1;
    return totals;
  }, { count: 0, amount: 0, pendingCount: 0, pendingAmount: 0, clearedCount: 0, bouncedCount: 0 });
  function beginEdit(row: Cheque) { const selectedAccount = currentAccounts.find((account) => account.code === row.bankAccountCode); setNumber(row.number); setBankName(selectedAccount?.bankName || selectedAccount?.description || ''); setBankBranch(selectedAccount?.bankBranch || ''); setBankAccountNumber(row.bankAccountNumber || ''); setDate(row.date); setParty(row.party); setAmount(String(row.amount)); setStatus(row.status); setCheckNumber(row.checkNumber); setDirection(row.direction || ''); setClearedDate(row.clearedDate || ''); setEditing(true); setBaseline(row); setEditorOpen(true) }
  useTableActionShortcuts(selectedIds, (id) => { const row = rows.find((candidate) => candidate.number === id); if (row) beginEdit(row); }, setDeleteNumbers);
  async function submit(addAnother = false) {
    if (!status) { toast.error('Select a status'); return }
    if (!party) { toast.error('Select a party'); return }
    if (!bankName.trim()) { toast.error('Enter a bank name'); return }
    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) { toast.error('Enter an amount greater than zero'); return }
    setSaving(true)
    try {
      await onSave({ number, bankAccountCode: '', bankName, bankBranch, bankAccountNumber, date, party, amount: numericAmount, status: status as Cheque['status'], checkNumber, direction, clearedDate, ...(editing && baseline ? { __baseline: baseline } : {}) });
      toast.success(editing ? 'Cheque updated' : 'Cheque saved');
      if (addAnother && !editing) {
        setEditing(false); setBaseline(null); setBankName(''); setBankBranch(''); setBankAccountNumber(''); setParty(''); setCheckNumber(''); setAmount(''); setDate(today()); setStatus('PENDING'); setDirection(''); setClearedDate(today());
        setNumber(await officeBridge.ids.next('cheque'));
        window.requestAnimationFrame(() => document.getElementById('cheque-party')?.focus());
      } else {
        setEditorOpen(false);
      }
    }
    catch (error) { toast.error(error instanceof Error ? error.message : typeof error === 'string' ? error : 'Could not save cheque') }
    finally { setSaving(false) }
  }
  function hideOption(value: string, key: string, hidden: string[], setHidden: (values: string[]) => void) {
    const next = hidden.some((entry) => entry.toLocaleLowerCase() === value.toLocaleLowerCase()) ? hidden : [...hidden, value]
    setHidden(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  function restoreOption(value: string, key: string, hidden: string[], setHidden: (values: string[]) => void) {
    const next = hidden.filter((entry) => entry.toLocaleLowerCase() !== value.toLocaleLowerCase())
    setHidden(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  async function renameBankOption(kind: 'bankName' | 'bankBranch', oldName: string, newName: string) {
    if (oldName.trim().toLocaleLowerCase() === newName.trim().toLocaleLowerCase()) return
    const matches = chequeBankAccounts.filter((account) => (kind === 'bankName' ? account.bankName || account.description : account.bankBranch || '').trim().toLocaleLowerCase() === oldName.trim().toLocaleLowerCase())
    const existingOptions = kind === 'bankName'
      ? chequeBankAccounts.map((account) => account.bankName || account.description)
      : chequeBankAccounts.map((account) => account.bankBranch || '')
    if (existingOptions.some((option) => option.trim().toLocaleLowerCase() === newName.trim().toLocaleLowerCase())) throw new Error(`${kind === 'bankName' ? 'Bank name' : 'Branch'} already exists`)
    const updated: Account[] = []
    for (const account of matches) {
      const nextBankName = kind === 'bankName' ? newName.trim() : account.bankName || account.description
      const nextBankBranch = kind === 'bankBranch' ? newName.trim() : account.bankBranch || ''
      const description = nextBankBranch ? `${nextBankName} — ${nextBankBranch}` : nextBankName
      updated.push(await officeBridge.accounts.save({ ...account, description, bankName: nextBankName, bankBranch: nextBankBranch, __baseline: account }))
    }
    setAccountOverrides((current) => [...current.filter((account) => !updated.some((next) => next.code === account.code)), ...updated])
    if (kind === 'bankName') restoreOption(newName, HIDDEN_BANK_NAMES_KEY, hiddenBankNames, setHiddenBankNames)
    else restoreOption(newName, HIDDEN_BANK_BRANCHES_KEY, hiddenBankBranches, setHiddenBankBranches)
  }
  async function deleteBankOption(kind: 'bankName' | 'bankBranch', value: string) {
    if (!window.confirm(`Remove “${value}” from the saved ${kind === 'bankName' ? 'bank names' : 'branches'} list? Existing chart accounts and cheques will remain unchanged.`)) return false
    if (kind === 'bankName') hideOption(value, HIDDEN_BANK_NAMES_KEY, hiddenBankNames, setHiddenBankNames)
    else hideOption(value, HIDDEN_BANK_BRANCHES_KEY, hiddenBankBranches, setHiddenBankBranches)
    toast.success(`${kind === 'bankName' ? 'Bank name' : 'Branch'} removed from suggestions`)
    return true
  }
  const bankNameOptions = [...new Set(chequeBankAccounts.map((account) => account.bankName || account.description).filter(Boolean))]
    .filter((name) => !hiddenBankNames.some((hidden) => hidden.toLocaleLowerCase() === name.toLocaleLowerCase()))
  const bankBranchOptions = [...new Set(chequeBankAccounts.map((account) => account.bankBranch || '').filter(Boolean))]
    .filter((branch) => !hiddenBankBranches.some((hidden) => hidden.toLocaleLowerCase() === branch.toLocaleLowerCase()))
  return <section className="space-y-5"><PageHeader title="Cheque Register" description="Track outstanding cheques and update their status as they clear." />
    <Dialog open={editorOpen} onOpenChange={setEditorOpen}><DialogContent className="flex max-h-[90vh] w-[min(92vw,48rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"><DialogHeader className="border-b px-6 py-5"><DialogTitle>{editing ? 'Edit cheque' : 'New cheque record'}</DialogTitle><DialogDescription>Record the check number, bank, party, amount, and current status.</DialogDescription></DialogHeader>
      <FieldGroup className="grid min-h-0 flex-1 content-start grid-cols-1 gap-x-5 gap-y-5 overflow-y-auto p-6 sm:grid-cols-2">
        <FormSectionHeading title="Cheque Recieving Details" />
        <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"><span>Cheque ID:</span><span className="font-medium tabular-nums text-foreground">{number}</span></div>
        <Field label="Party" id="cheque-party" required><FormSelect id="cheque-party" value={party} onChange={setParty} searchable placeholder="Select a party" emptyHint="Add the party account in Chart of Accounts, then return here." options={partyChoices.map((account) => ({ value: account.code, label: `${account.description} — ${account.code}` }))} /></Field>
        <PersistentSelectField label="Bank Name" id="cheque-bank-name" value={bankName} onChange={setBankName} options={bankNameOptions} searchable openOnFocus disableWhenEmpty={false} onAdd={async (value) => restoreOption(value, HIDDEN_BANK_NAMES_KEY, hiddenBankNames, setHiddenBankNames)} onRenameOption={(oldName, newName) => renameBankOption('bankName', oldName, newName)} onDeleteOption={(value) => deleteBankOption('bankName', value)} addDescription="This bank name will be saved with the cheque." required emptyHint="Enter a bank name." />
        <PersistentSelectField label="Bank Branch" id="cheque-bank-branch" value={bankBranch} onChange={setBankBranch} options={bankBranchOptions} searchable openOnFocus disableWhenEmpty={false} onAdd={async (value) => restoreOption(value, HIDDEN_BANK_BRANCHES_KEY, hiddenBankBranches, setHiddenBankBranches)} onRenameOption={(oldName, newName) => renameBankOption('bankBranch', oldName, newName)} onDeleteOption={(value) => deleteBankOption('bankBranch', value)} addDescription="This branch will be saved with the cheque." required={false} emptyHint="Enter a bank branch." />
        <Field label="A/C No." id="cheque-bank-account-number"><Input id="cheque-bank-account-number" value={bankAccountNumber} onChange={(event) => setBankAccountNumber(event.currentTarget.value)} /></Field>
        <Field label="Cheque Number" id="check-number"><Input id="check-number" value={checkNumber} onChange={(event) => setCheckNumber(event.target.value)} /></Field>
        <Field label="Cheque date" id="cheque-date" required><DatePicker id="cheque-date" value={date} onChange={setDate} required /></Field>
        <Field label="Amount" id="cheque-amount"><PakistaniNumberInput id="cheque-amount" required value={amount} onChange={setAmount} /></Field>
        <FormSectionHeading title="Payment details" />
        <Field label="Status" id="cheque-status" required><FormSelect id="cheque-status" value={status} onChange={setStatus} saveOnLast placeholder="Select status" options={[['PENDING', 'Waiting to clear'], ['CLEARED', 'Cleared'], ['BOUNCED', 'Bounced']].map(([value, label]) => ({ value, label }))} /></Field>
        {status === 'CLEARED' && <>
          <Field label="Cleared date" id="cheque-cleared-date" required={status === 'CLEARED'}><DatePicker id="cheque-cleared-date" value={clearedDate} onChange={setClearedDate} required={status === 'CLEARED'} /></Field>
          <Field label="Transaction direction" id="cheque-direction" required={status === 'CLEARED'}><FormSelect id="cheque-direction" value={direction} onChange={(value) => setDirection(value as typeof direction)} saveOnLast placeholder="Select direction" options={[{ value: 'PAYMENT', label: 'Payment to party' }, { value: 'RECEIPT', label: 'Receipt from party' }]} /></Field>
          <p className="text-sm text-muted-foreground sm:col-span-2">Clearing posts a balanced entry on the cleared date. Payment debits the party; receipt debits the bank account.</p>
        </>}
      </FieldGroup>
      <DialogFooter className="mt-0 border-t px-6 py-5 pb-6"><Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>Cancel</Button><Button className={!editing ? 'sr-only' : undefined} tabIndex={editing ? undefined : -1} data-operator-save title="Save cheque (Ctrl+S)" onClick={() => void submit()} disabled={saving || !bankName.trim() || !status}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save cheque'}</Button>{!editing && <Button variant="secondary" data-operator-save-and-add onClick={() => void submit(true)} disabled={saving || !bankName.trim() || !status}>{saving ? 'Saving…' : 'Save and add another'}</Button>}</DialogFooter>
    </DialogContent></Dialog>
    <Card><CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><CardTitle className="text-base">Cheque activity</CardTitle><CardDescription>{chequeTotals.count} records · {chequeTotals.pendingCount} awaiting clearance · {chequeTotals.clearedCount} cleared · {chequeTotals.bouncedCount} bounced</CardDescription></div><Button data-operator-new title="New cheque (Ctrl+N)" disabled={reservingNumber || saving} onClick={() => void beginCreate()}><Mdl2Icon name="add" data-icon="inline-start" />{reservingNumber ? 'Preparing…' : 'New cheque'}</Button></CardHeader><CardContent className="grid gap-3">
      <p className="text-sm text-muted-foreground">Outstanding amount: <span className="font-semibold tabular-nums text-foreground">{money(chequeTotals.pendingAmount)}</span><span className="sr-only"> · Total recorded: {money(chequeTotals.amount)}</span></p>
      <TableSelectionToolbar count={selectedIds.length} onClear={() => setSelectedIds([])} onDelete={() => setDeleteNumbers(selectedIds)} />
      <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead className="w-10"><Checkbox aria-label="Select all cheques" checked={rows.length > 0 && rows.every((row) => selectedIds.includes(row.number))} indeterminate={rows.some((row) => selectedIds.includes(row.number)) && !rows.every((row) => selectedIds.includes(row.number))} onCheckedChange={(checked) => toggleAll(checked)} /></TableHead><TableHead>Cheque ID</TableHead><TableHead>Party name</TableHead><TableHead>Cheque No</TableHead><TableHead>Cheque Date</TableHead><TableHead>Bank detail</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.number} onClick={(event) => toggleRowSelectionFromClick(event, () => toggle(row.number))} className="cursor-pointer" data-state={selectedIds.includes(row.number) ? "selected" : undefined}><TableCell><Checkbox aria-label={`Select cheque ${row.number}`} checked={selectedIds.includes(row.number)} onCheckedChange={() => toggle(row.number)} /></TableCell><TableCell className="font-medium">{row.number}</TableCell><TableCell>{partyChoices.find((account) => account.code === row.party)?.description ?? row.party}</TableCell><TableCell>{row.checkNumber || '—'}</TableCell><TableCell>{formatDate(row.date)}</TableCell><TableCell>{accounts.find((account) => account.code === row.bankAccountCode)?.description ?? row.bankAccountCode}</TableCell><TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell><TableCell><Badge variant="secondary">{{ PENDING: "Waiting to clear", CLEARED: "Cleared", BOUNCED: "Bounced", RETURNED: "Returned", CANCELLED: "Cancelled" }[row.status] ?? row.status}</Badge></TableCell><TableCell className="whitespace-nowrap"><div className="flex items-center justify-end gap-1"><Button variant="ghost" size="icon-sm" title={`Edit cheque ${row.number}`} aria-label={`Edit cheque ${row.number}`} onClick={() => beginEdit(row)}><Mdl2Icon name="edit" /></Button><Button variant="ghost" size="icon-sm" title={`Delete cheque ${row.number}`} aria-label={`Delete cheque ${row.number}`} onClick={() => setDeleteNumbers([row.number])}><Mdl2Icon name="delete" /></Button></div></TableCell></TableRow>)}{rows.length === 0 && <TableRow><TableCell colSpan={9} className="h-20 text-center text-muted-foreground">No cheques recorded yet.</TableCell></TableRow>}</TableBody></Table></div></CardContent></Card>
    <BulkDeleteDialog ids={deleteNumbers} label="cheque" onOpenChange={(open) => { if (!open) setDeleteNumbers([]) }} onDelete={onDelete} onDeleted={(deleted) => { setSelectedIds((current) => current.filter((id) => !deleted.includes(id))) }} />
  </section>
}
