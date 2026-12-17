import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Callout, FormGroup, HTMLSelect, InputGroup } from '@blueprintjs/core'
import { DialogActions, DraggableDialog } from '../../components/DraggableDialog'
import type { Security } from '../../domain/types'
import { currentLocalPriceDate } from '../../utils/priceUpdates'
import {
  transactionKinds, transactionType, type AccountInput, type AccountKind, type PortfolioAccount,
  type PortfolioTransaction, type TransactionInput, type TransactionKind,
} from './portfolioLedger'

function PortfolioForm({ title, onClose, onSave, children }: {
  title: string; onClose(): void; onSave(): Promise<void>; children: ReactNode
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setError('')
    setSaving(true)
    try {
      await onSave()
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setSaving(false)
    }
  }

  return <DraggableDialog title={title} onClose={() => { if (!saving) onClose() }}>
    <form onSubmit={submit} className="form-grid portfolio-form">
      {children}
      {error && <Callout intent="danger" role="alert">{error}</Callout>}
      <DialogActions>
        <Button text="Cancel" onClick={onClose} disabled={saving}/>
        <Button type="submit" text="Save" intent="primary" loading={saving}/>
      </DialogActions>
    </form>
  </DraggableDialog>
}

export function AccountForm({ kind, onSave, onClose }: {
  kind: AccountKind; onSave(input: AccountInput): Promise<void>; onClose(): void
}) {
  const id = useId()
  const [name, setName] = useState('')
  const [currencyCode, setCurrencyCode] = useState('')

  return <PortfolioForm title="New account" onClose={onClose} onSave={() => onSave({ kind, name, currencyCode })}>
    <FormGroup label="Account name" labelFor={`${id}-name`}>
      <InputGroup id={`${id}-name`} required autoFocus value={name} onChange={(event) => setName(event.target.value)}/>
    </FormGroup>
    {kind === 'cash' && <FormGroup label="Currency" labelFor={`${id}-currency`}>
      <InputGroup id={`${id}-currency`} required maxLength={3} placeholder="CHF" value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())}/>
    </FormGroup>}
  </PortfolioForm>
}

export interface TransactionPreset {
  kind: TransactionKind
  cashAccountId?: string
  title: string
}

const securityTransactionKinds = transactionKinds.filter((kind) => {
  const type = transactionType(kind)
  return type.securities || type.dividend
})

export function TransactionForm({ transaction, preset, securityId, kind, accounts, securities, onSave, onClose }: {
  transaction?: PortfolioTransaction; preset?: TransactionPreset; kind: AccountKind; accounts: PortfolioAccount[]; securities: Security[]
  securityId?: string
  onSave(input: TransactionInput, id?: string): Promise<void>; onClose(): void
}) {
  const id = useId()
  const [input, setInput] = useState<TransactionInput>(() => {
    if (transaction) return transaction
    const hasCash = accounts.some((account) => account.kind === 'cash')
    const hasSecurities = accounts.some((account) => account.kind === 'securities')
    const defaultKind = securityId ? (hasCash ? (hasSecurities ? 'buy' : 'dividend') : 'opening_position')
      : kind === 'securities' || !hasCash ? 'opening_position' : 'deposit'
    return { kind: preset?.kind ?? defaultKind, cashAccountId: preset?.cashAccountId, securityId, effectiveDate: currentLocalPriceDate() }
  })
  const type = transactionType(input.kind)
  const currency = accounts.find((account) => account.id === input.cashAccountId)?.currencyCode
  const set = (field: keyof TransactionInput, value: string) => setInput((current) => ({ ...current, [field]: value }))
  const selectKind = (kind: TransactionKind) => setInput(({ effectiveDate, brokerReference, note }) => ({ kind, effectiveDate, brokerReference, note, securityId }))
  const accountField = (field: 'cashAccountId' | 'securitiesAccountId' | 'destinationAccountId', label: string, accountKind: AccountKind, required = true) => {
    const choices = accounts.filter((account) => account.kind === accountKind && (
      field !== 'destinationAccountId' || (account.id !== input.cashAccountId && account.id !== input.securitiesAccountId &&
        (accountKind !== 'cash' || !currency || account.currencyCode === currency))
    ))
    const noDestination = field === 'destinationAccountId' && choices.length === 0
    const missingAccount = required && choices.length === 0 && field !== 'destinationAccountId'
    return <FormGroup label={label} labelInfo={required ? undefined : '(optional)'} labelFor={`${id}-${field}`}
      helperText={noDestination ? (accountKind === 'cash' && currency ? `A transfer requires another cash account in ${currency}.` : 'A transfer requires another account of the same type.')
        : missingAccount ? `Add a ${accountKind} account to record this transaction.` : undefined}>
      <HTMLSelect id={`${id}-${field}`} fill required={required} value={input[field] ?? ''}
        disabled={Boolean(preset?.cashAccountId && field === 'cashAccountId')} autoFocus={Boolean(preset && field === 'destinationAccountId')}
        onChange={(event) => {
          const value = event.target.value
          setInput((current) => ({ ...current, [field]: value, ...(field !== 'destinationAccountId' ? { destinationAccountId: null } : {}) }))
        }}>
        <option value="">{required ? 'Select an account' : 'None'}</option>
        {choices.map((account) => <option key={account.id} value={account.id}>
          {[account.name, account.currencyCode].filter(Boolean).join(' · ')}
        </option>)}
      </HTMLSelect>
    </FormGroup>
  }
  const amountField = (field: 'cashAmount' | 'quantity' | 'feeAmount' | 'withholdingAmount', label: string, required = true) =>
    <FormGroup label={label} labelInfo={required ? undefined : '(optional)'} labelFor={`${id}-${field}`}
      helperText={input.kind === 'interest' && field === 'cashAmount' ? 'Enter a negative amount for interest charged.' : undefined}>
      <InputGroup id={`${id}-${field}`} inputMode="decimal" required={required} value={input[field] ?? ''}
        autoFocus={Boolean(preset && !type.transfer && field === 'cashAmount')} onChange={(event) => set(field, event.target.value)}/>
    </FormGroup>

  return <PortfolioForm title={transaction ? 'Edit transaction' : preset?.title ?? 'New transaction'} onClose={onClose} onSave={() => onSave(input, transaction?.id)}>
    <div className="portfolio-form-row">
      {!preset && <FormGroup label="Transaction type" labelFor={`${id}-type`}>
        <HTMLSelect id={`${id}-type`} fill value={input.kind} onChange={(event) => selectKind(event.target.value as TransactionKind)}>
          {(securityId ? securityTransactionKinds : transactionKinds).map((kind) => <option key={kind} value={kind}>{transactionType(kind).label}</option>)}
        </HTMLSelect>
      </FormGroup>}
      <FormGroup label="Date" labelFor={`${id}-date`}>
        <InputGroup id={`${id}-date`} type="date" required value={input.effectiveDate} onChange={(event) => set('effectiveDate', event.target.value)}/>
      </FormGroup>
    </div>
    {type.cash && accountField('cashAccountId', type.transfer ? 'Source cash account' : 'Cash account', 'cash')}
    {(type.securities || type.dividend) && accountField('securitiesAccountId', type.transfer ? 'Source securities account' : 'Securities account', 'securities', !type.dividend)}
    {type.transfer && accountField('destinationAccountId', 'Destination account', type.transfer)}
    {(type.securities || type.dividend) && <FormGroup label="Security" labelFor={`${id}-security`}>
      <HTMLSelect id={`${id}-security`} fill required disabled={Boolean(securityId)} value={input.securityId ?? ''} onChange={(event) => set('securityId', event.target.value)}>
        <option value="">Select a security</option>
        {securities.map((security) => <option key={security.id} value={security.id}>{security.symbol} · {security.name}</option>)}
      </HTMLSelect>
    </FormGroup>}
    <div className="portfolio-form-row">
      {type.securities && amountField('quantity', 'Quantity')}
      {type.cash && amountField('cashAmount', type.fee || type.dividend ? 'Gross amount' : 'Amount')}
    </div>
    {type.fee && amountField('feeAmount', 'Fee', false)}
    {type.dividend && amountField('withholdingAmount', 'Withholding tax', false)}
    <div className="portfolio-form-row">
      <FormGroup label="Broker reference" labelInfo="(optional)" labelFor={`${id}-reference`}>
        <InputGroup id={`${id}-reference`} value={input.brokerReference ?? ''} onChange={(event) => set('brokerReference', event.target.value)}/>
      </FormGroup>
      <FormGroup label="Note" labelInfo="(optional)" labelFor={`${id}-note`}>
        <InputGroup id={`${id}-note`} value={input.note ?? ''} onChange={(event) => set('note', event.target.value)}/>
      </FormGroup>
    </div>
  </PortfolioForm>
}
