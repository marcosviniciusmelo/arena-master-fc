// The UI speaks in millions. The transaction ledger always uses integer euros.
export function millions(n: number) {
  return (n / 1_000_000).toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 6 })
}
export function euros(n: number) {
  return '€ ' + (n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 6 }) + ' mi'
}
export function fromMillions(raw: string) {
  const input = raw.trim()
  if (!input) return 0
  if (!/^(?:\d{1,6}(?:[,.]\d{0,6})?|[,.]\d{1,6})$/.test(input)) return null
  const [whole, part = ''] = input.split(/[,.]/)
  return Number(whole) * 1_000_000 + Number(part.padEnd(6, '0'))
}
