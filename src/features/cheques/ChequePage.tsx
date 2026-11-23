import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { Account, Bank, Cheque } from '@/types'
import { DatePicker } from '@/components/forms/DatePicker'
import { FormSectionHeading } from '@/components/forms/FormSectionHeading'
import { formatMoney as money } from '@/lib/formatters'
import { todayIsoDate as today } from '@/lib/formatters'
import { FormSelect, Field } from '@/components/forms/Fields'
import { PageHeader } from '@/components/layout/PageHeader'
import { Checkbox } from '@/components/ui/checkbox'
import { BulkDeleteDialog, TableSelectionToolbar, useRowSelection, useTableActionShortcuts } from '@/components/tables/RowSelection'

export function ChequePage({ rows, banks, accounts, onSave, onDelete }: { rows: Cheque[]; banks: Bank[]; accounts: Account[]; onSave: (value: Cheque & { __baseline?: Partial<Cheque> }) => Promise<void>; onDelete: (number: string) => Promise<void> }) {
  const [number, setNumber] = useState(''); const [bankCode, setBankCode] = useState(''); const [date, setDate] = useState(today()); const [party, setParty] = useState(''); const [amount, setAmount] = useState(''); const [status, setStatus] = useState(''); const [checkNumber, setCheckNumber] = useState(''); const [direction, setDirection] = useState<'' | 'PAYMENT' | 'RECEIPT'>(''); const [bankAccountCode, setBankAccountCode] = useState(''); const [clearedDate, setClearedDate] = useState(today()); const [saving, setSaving] = useState(false); const [reservingNumber, setReservingNumber] = useState(false); const [editorOpen, setEditorOpen] = useState(false); const [editing, setEditing] = useState(false); const [baseline, setBaseline] = useState<Cheque | null>(null); const [deleteNumbers, setDeleteNumbers] = useState<string[]>([])
  const { selectedIds, setSelectedIds, toggle, toggleAll } = useRowSelection(rows.map((row) => row.number));
  useEffect(() => { if (!editorOpen) return; const frame = window.requestAnimationFrame(() => document.getElementById('cheque-bank')?.focus()); return () => window.cancelAnimationFrame(frame) }, [editorOpen])
  const partyRoot = accounts.find((account) => account.description.trim().toLowerCase() === 'party')
  async function beginCreate() {
    setReservingNumber(true)
    try { setNumber(await window.office.ids.next('cheque')); setDate(today()); setParty(''); setAmount(''); setStatus('PENDING'); setCheckNumber(''); setDirection(''); setBankAccountCode(banks.find((bank) => bank.code === bankCode)?.ledgerAccountCode || ''); setClearedDate(today()); setEditing(false); setBaseline(null); setEditorOpen(true) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not prepare a new cheque') }
    finally { setReservingNumber(false) }
  }
  const partyCodes = new Set<string>()
  if (partyRoot) { partyCodes.add(partyRoot.code); let changed = true; while (changed) { changed = false; for (const account of accounts) if (account.parentCode && partyCodes.has(account.parentCode) && !partyCodes.has(account.code)) { partyCodes.add(account.code); changed = true } } }
  const partyChoices = accounts.filter((account) => (partyRoot ? account.code !== partyRoot.code && partyCodes.has(account.code) : false) || account.description.trim().toLowerCase() === 'cash in hand')
  function beginEdit(row: Cheque) { setNumber(row.number); setBankCode(row.bankCode); setDate(row.date); setParty(row.party); setAmount(String(row.amount)); setStatus(row.status); setCheckNumber(row.checkNumber); setDirection(row.direction || ''); setBankAccountCode(banks.find((bank) => bank.code === row.bankCode)?.ledgerAccountCode || row.bankAccountCode || ''); setClearedDate(row.clearedDate || ''); setEditing(true); setBaseline(row); setEditorOpen(true) }
  useTableActionShortcuts(selectedIds, (id) => { const row = rows.find((candidate) => candidate.number === id); if (row) beginEdit(row); }, setDeleteNumbers);
  async function submit(addAnother = false) {
    if (!status) { toast.error('Select a status'); return }
    setSaving(true)
    try {
      await onSave({ number, bankCode, date, party, amount: Number(amount), status: status as Cheque['status'], checkNumber, direction, bankAccountCode, clearedDate, ...(editing && baseline ? { __baseline: baseline } : {}) });
      toast.success(editing ? 'Cheque updated' : 'Cheque saved');
      if (addAnother && !editing) {
        setEditing(false); setBaseline(null); setCheckNumber(''); setAmount(''); setDate(today()); setStatus('PENDING'); setDirection(''); setClearedDate(today());
        setNumber(await window.office.ids.next('cheque'));
        setBankAccountCode(banks.find((bank) => bank.code === bankCode)?.ledgerAccountCode || '');
      } else {
        setEditorOpen(false);
      }
    }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save cheque') }
    finally { setSaving(false) }
  }
  return <section className="space-y-5"><PageHeader title="Cheque Register" description="Record and track cheque details, linked banks, parties, and clearance status." actions={<Button data-operator-new title="New cheque (Ctrl+N)" disabled={reservingNumber || saving} onClick={() => void beginCreate()}><Plus data-icon="inline-start" />{reservingNumber ? 'Preparing…' : 'New cheque'}</Button>} />
    <Dialog open={editorOpen} onOpenChange={setEditorOpen}><DialogContent className="flex max-h-[90vh] w-[min(92vw,48rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"><DialogHeader className="border-b px-6 py-5"><DialogTitle>{editing ? 'Edit cheque' : 'New cheque record'}</DialogTitle><DialogDescription>Record the check number, bank, party, amount, and current status.</DialogDescription></DialogHeader>
      <FieldGroup className="grid min-h-0 flex-1 content-start grid-cols-1 gap-x-5 gap-y-5 overflow-y-auto p-6 sm:grid-cols-2">
        <FormSectionHeading title="Cheque details" />
        <Field label="Cheque ID" id="cheque-id"><Input id="cheque-id" value={number} disabled /></Field>
        <Field label="Check Number" id="check-number"><Input id="check-number" value={checkNumber} onChange={(event) => setCheckNumber(event.target.value)} /></Field>
        <Field label="Bank" id="cheque-bank" required><FormSelect id="cheque-bank" value={bankCode} onChange={(value) => { setBankCode(value); setBankAccountCode(banks.find((bank) => bank.code === value)?.ledgerAccountCode || '') }} searchable placeholder="Select a bank" emptyHint="Add the bank in Banks, link its ledger account, then return here." options={banks.map((bank) => ({ value: bank.code, label: `${bank.code} — ${bank.name}` }))} /></Field>
        <Field label="Cheque date" id="cheque-date" required><DatePicker id="cheque-date" value={date} onChange={setDate} required /></Field>
        <FormSectionHeading title="Payment details" />
        <Field label="Party" id="cheque-party" required><FormSelect id="cheque-party" value={party} onChange={setParty} searchable placeholder="Select a party" emptyHint="Add the party account in Chart of Accounts, then return here." options={partyChoices.map((account) => ({ value: account.code, label: `${account.description} — ${account.code}` }))} /></Field>
        <Field label="Amount" id="cheque-amount"><Input id="cheque-amount" type="number" min="0" step="any" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
        <Field label="Status" id="cheque-status" required><FormSelect id="cheque-status" value={status} onChange={setStatus} placeholder="Select status" options={[['PENDING', 'Waiting to clear'], ['CLEARED', 'Cleared'], ['RETURNED', 'Returned'], ['CANCELLED', 'Cancelled']].map(([value, label]) => ({ value, label }))} /></Field>
        {status === 'CLEARED' && <>
          <Field label="Cleared date" id="cheque-cleared-date" required={status === 'CLEARED'}><DatePicker id="cheque-cleared-date" value={clearedDate} onChange={setClearedDate} required={status === 'CLEARED'} /></Field>
          <Field label="Transaction direction" id="cheque-direction" required={status === 'CLEARED'}><FormSelect id="cheque-direction" value={direction} onChange={(value) => setDirection(value as typeof direction)} placeholder="Select direction" options={[{ value: 'PAYMENT', label: 'Payment to party' }, { value: 'RECEIPT', label: 'Receipt from party' }]} /></Field>
          <p className="text-sm text-muted-foreground">Bank ledger account: {accounts.find((account) => account.code === bankAccountCode)?.description ?? (bankAccountCode ? bankAccountCode : 'Not linked. Edit this bank in Banks to assign its ledger account.')}</p>
          <p className="text-sm text-muted-foreground sm:col-span-2">Clearing posts a balanced entry on the cleared date. Payment debits the party; receipt debits the bank account.</p>
        </>}
      </FieldGroup>
      <DialogFooter className="mt-0 border-t px-6 py-5 pb-6"><Button data-operator-save title="Save cheque (Ctrl+S)" onClick={() => void submit()} disabled={saving || !banks.length || !status}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save cheque'}</Button>{!editing && <Button variant="secondary" onClick={() => void submit(true)} disabled={saving || !banks.length || !status}>{saving ? 'Saving…' : 'Save and add another'}</Button>}</DialogFooter>
    </DialogContent></Dialog>
    <Card><CardHeader><CardTitle className="text-base">Saved cheques</CardTitle><CardDescription>{rows.length} record{rows.length === 1 ? '' : 's'}</CardDescription></CardHeader><CardContent className="grid gap-3">
      <TableSelectionToolbar count={selectedIds.length} onClear={() => setSelectedIds([])} onDelete={() => setDeleteNumbers(selectedIds)} />
      <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead className="w-10"><Checkbox aria-label="Select all cheques" checked={rows.length > 0 && rows.every((row) => selectedIds.includes(row.number))} indeterminate={rows.some((row) => selectedIds.includes(row.number)) && !rows.every((row) => selectedIds.includes(row.number))} onCheckedChange={(checked) => toggleAll(checked)} /></TableHead><TableHead>Cheque ID</TableHead><TableHead>Check Number</TableHead><TableHead>Date</TableHead><TableHead>Bank</TableHead><TableHead>Party</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row.number} data-state={selectedIds.includes(row.number) ? "selected" : undefined}><TableCell><Checkbox aria-label={`Select cheque ${row.number}`} checked={selectedIds.includes(row.number)} onCheckedChange={() => toggle(row.number)} /></TableCell><TableCell className="font-medium">{row.number}</TableCell><TableCell>{row.checkNumber || '—'}</TableCell><TableCell>{row.date}</TableCell><TableCell>{banks.find((bank) => bank.code === row.bankCode)?.name ?? row.bankCode}</TableCell><TableCell>{row.party}</TableCell><TableCell><Badge variant="secondary">{{ PENDING: "Waiting to clear", CLEARED: "Cleared", RETURNED: "Returned", CANCELLED: "Cancelled" }[row.status] ?? row.status}</Badge></TableCell><TableCell className="text-right tabular-nums">{money(row.amount)}</TableCell><TableCell className="whitespace-nowrap"><div className="flex items-center justify-end gap-1"><Button variant="ghost" size="icon-sm" title={`Edit cheque ${row.number}`} aria-label={`Edit cheque ${row.number}`} onClick={() => beginEdit(row)}><Pencil /></Button><Button variant="ghost" size="icon-sm" title={`Delete cheque ${row.number}`} aria-label={`Delete cheque ${row.number}`} onClick={() => setDeleteNumbers([row.number])}><Trash2 /></Button></div></TableCell></TableRow>)}{rows.length === 0 && <TableRow><TableCell colSpan={9} className="h-20 text-center text-muted-foreground">No cheques recorded yet.</TableCell></TableRow>}</TableBody></Table></div></CardContent></Card>
    <BulkDeleteDialog ids={deleteNumbers} label="cheque" onOpenChange={(open) => { if (!open) setDeleteNumbers([]) }} onDelete={onDelete} onDeleted={(deleted) => { setSelectedIds((current) => current.filter((id) => !deleted.includes(id))) }} />
  </section>
}
