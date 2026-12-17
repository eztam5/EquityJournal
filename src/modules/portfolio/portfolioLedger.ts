import { cleanRequired } from '../../data/repository'

export type AccountKind = 'cash' | 'securities'

export interface AccountInput {
  name: string
  kind: AccountKind
  currencyCode?: string | null
}

export interface PortfolioAccount {
  id: string
  name: string
  kind: AccountKind
  currencyCode: string | null
}

export const transactionTypes = {
  deposit: { label: 'Deposit', cash: true },
  withdrawal: { label: 'Withdrawal', cash: true },
  buy: { label: 'Buy', cash: true, securities: true, fee: true },
  sell: { label: 'Sell', cash: true, securities: true, fee: true },
  dividend: { label: 'Dividend', cash: true, dividend: true },
  interest: { label: 'Interest', cash: true },
  fee: { label: 'Fee', cash: true },
  tax: { label: 'Tax', cash: true },
  cash_transfer: { label: 'Cash transfer', cash: true, transfer: 'cash' },
  securities_transfer: { label: 'Securities transfer', securities: true, transfer: 'securities' },
  opening_cash: { label: 'Opening cash balance', cash: true },
  opening_position: { label: 'Opening position', securities: true },
} satisfies Record<string, TransactionType>

interface TransactionType {
  label: string
  cash?: boolean
  securities?: boolean
  fee?: boolean
  dividend?: boolean
  transfer?: AccountKind
}

export type TransactionKind = keyof typeof transactionTypes
export const transactionKinds = Object.keys(transactionTypes) as TransactionKind[]
export function transactionType(kind: TransactionKind): TransactionType { return transactionTypes[kind] }

export interface TransactionInput {
  kind: TransactionKind
  effectiveDate: string
  cashAccountId?: string | null
  securitiesAccountId?: string | null
  destinationAccountId?: string | null
  securityId?: string | null
  cashAmount?: string | null
  quantity?: string | null
  feeAmount?: string | null
  withholdingAmount?: string | null
  brokerReference?: string | null
  note?: string | null
}

export interface PortfolioTransaction extends Required<TransactionInput> {
  id: string
  cashCurrency: string | null
}

function optionalText(value: string | null | undefined): string | null {
  return value?.trim() || null
}

function transactionDate(value: string): string {
  const result = value.trim()
  const parsed = new Date(`${result}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== result) {
    throw new Error('Enter a valid transaction date.')
  }
  return result
}

export function prepareAccount(id: string, input: AccountInput): PortfolioAccount {
  const { kind } = input
  if (kind !== 'cash' && kind !== 'securities') throw new Error('Choose an account type.')
  const currencyCode = kind === 'cash' ? input.currencyCode?.trim().toUpperCase() ?? '' : null
  if (currencyCode !== null && !/^[A-Z]{3}$/.test(currencyCode)) throw new Error('Enter a three-letter currency code, such as CHF.')
  return { id, kind, currencyCode, name: cleanRequired(input.name, 'an account name') }
}

function decimal(value: string | null | undefined, label: string, allowNegative = false, allowZero = false): string {
  const text = value?.trim() ?? ''
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) || (!allowNegative && text.startsWith('-'))) {
    throw new Error(`Enter a valid ${label} using a decimal point.`)
  }
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.')
  const integerPart = whole.replace(/^0+/, '') || '0'
  const fractionalPart = fraction.replace(/0+$/, '')
  const result = fractionalPart ? `${integerPart}.${fractionalPart}` : integerPart
  if (!allowZero && result === '0') throw new Error(`Enter a nonzero ${label}.`)
  return text.startsWith('-') && result !== '0' ? `-${result}` : result
}

export function prepareTransaction(id: string, input: TransactionInput, accounts: PortfolioAccount[]): PortfolioTransaction {
  if (!Object.hasOwn(transactionTypes, input.kind)) throw new Error('Choose a transaction type.')
  const { kind } = input
  const type = transactionType(kind)
  const effectiveDate = transactionDate(input.effectiveDate)
  function account(accountId: string | null | undefined, expectedKind: AccountKind, label: string) {
    const result = accounts.find((item) => item.id === accountId && item.kind === expectedKind)
    if (!result) throw new Error(`Choose ${label}.`)
    return result
  }
  const cash = type.cash ? account(input.cashAccountId, 'cash', 'a cash account') : null
  const securities = type.securities || (type.dividend && input.securitiesAccountId)
    ? account(input.securitiesAccountId, 'securities', 'a securities account') : null
  const destination = type.transfer ? account(input.destinationAccountId, type.transfer, 'a destination account') : null
  if (destination && (destination.id === cash?.id || destination.id === securities?.id)) throw new Error('Choose a different destination account.')
  if (kind === 'cash_transfer' && cash?.currencyCode !== destination?.currencyCode) throw new Error('Cash transfers require accounts with the same currency.')
  const securityId = type.securities || type.dividend ? optionalText(input.securityId) : null
  if ((type.securities || type.dividend) && !securityId) throw new Error('Choose a security.')
  const cashAmount = type.cash ? decimal(input.cashAmount, 'cash amount', kind === 'opening_cash' || kind === 'interest') : null
  const quantity = type.securities ? decimal(input.quantity, 'quantity', kind === 'opening_position') : null
  const feeAmount = type.fee && optionalText(input.feeAmount) ? decimal(input.feeAmount, 'fee', false, true) : null
  const withholdingAmount = type.dividend && optionalText(input.withholdingAmount) ? decimal(input.withholdingAmount, 'withholding tax', false, true) : null
  if (cashAmount && withholdingAmount && addDecimals(cashAmount, negate(withholdingAmount)).startsWith('-')) {
    throw new Error('Withholding tax cannot exceed the gross dividend.')
  }
  return {
    id, kind, effectiveDate, securityId, cashAmount, quantity, feeAmount, withholdingAmount,
    cashAccountId: cash?.id ?? null, cashCurrency: cash?.currencyCode ?? null,
    securitiesAccountId: securities?.id ?? null, destinationAccountId: destination?.id ?? null,
    brokerReference: optionalText(input.brokerReference), note: optionalText(input.note),
  }
}

function negate(amount: string): string {
  return amount.startsWith('-') ? amount.slice(1) : `-${amount}`
}

function addDecimals(left: string, right: string): string {
  const [leftWhole, leftFraction = ''] = left.split('.')
  const [rightWhole, rightFraction = ''] = right.split('.')
  const scale = Math.max(leftFraction.length, rightFraction.length)
  const total = BigInt(leftWhole + leftFraction.padEnd(scale, '0')) + BigInt(rightWhole + rightFraction.padEnd(scale, '0'))
  if (!scale) return total.toString()
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0')
  const fraction = digits.slice(-scale).replace(/0+$/, '')
  return (total < 0n ? '-' : '') + digits.slice(0, -scale) + (fraction ? `.${fraction}` : '')
}

export function cashMovement(transaction: PortfolioTransaction): string {
  const { kind, cashAmount, feeAmount, withholdingAmount } = transaction
  if (!cashAmount) return '0'
  switch (kind) {
    case 'buy': return negate(addDecimals(cashAmount, feeAmount ?? '0'))
    case 'sell': return addDecimals(cashAmount, negate(feeAmount ?? '0'))
    case 'dividend': return addDecimals(cashAmount, negate(withholdingAmount ?? '0'))
    case 'withdrawal':
    case 'fee':
    case 'tax':
    case 'cash_transfer': return negate(cashAmount)
    default: return cashAmount
  }
}

export function portfolioBalances(transactions: PortfolioTransaction[], asOf: string) {
  const cash = new Map<string, string>()
  const positions = new Map<string, Map<string, string>>()
  function add(map: Map<string, string>, key: string, value: string) {
    const balance = addDecimals(map.get(key) ?? '0', value)
    if (balance === '0') map.delete(key)
    else map.set(key, balance)
  }
  function addPosition(accountId: string, securityId: string, quantity: string) {
    const account = positions.get(accountId) ?? new Map<string, string>()
    add(account, securityId, quantity)
    positions.set(accountId, account)
  }
  for (const transaction of transactions) {
    if (transaction.effectiveDate > asOf) continue
    const { kind, cashAccountId, securitiesAccountId, destinationAccountId, securityId, quantity, cashAmount } = transaction
    if (cashAccountId) add(cash, cashAccountId, cashMovement(transaction))
    if (kind === 'cash_transfer' && destinationAccountId && cashAmount) add(cash, destinationAccountId, cashAmount)
    if (securityId && quantity && securitiesAccountId) {
      addPosition(securitiesAccountId, securityId, kind === 'sell' || kind === 'securities_transfer' ? negate(quantity) : quantity)
      if (kind === 'securities_transfer' && destinationAccountId) addPosition(destinationAccountId, securityId, quantity)
    }
  }
  return { cash, positions }
}
