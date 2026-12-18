import { Search, X } from 'lucide-react'

export interface TabOption<T extends string> {
  value: T
  label: string
  count?: number
}

interface TabsProps<T extends string> {
  label: string
  options: TabOption<T>[]
  value: T
  onChange: (value: T) => void
}

export function FilterTabs<T extends string>({ label, options, value, onChange }: TabsProps<T>) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} className="tab" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
          {option.count !== undefined && <span className="tab-count">{option.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="search">
      <Search size={15} aria-hidden />
      <input
        type="text"
        value={value}
        placeholder={label}
        aria-label={label}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') onChange('') }}
      />
      {value && <button className="icon-btn small" aria-label="Clear search" onClick={() => onChange('')}><X size={14} /></button>}
    </div>
  )
}

export interface DateRange {
  preset: 'any' | '7' | '30' | '90' | 'custom'
  from: string
  to: string
}

export const ANY_DATE: DateRange = { preset: 'any', from: '', to: '' }

export function inRange(iso: string | null, range: DateRange): boolean {
  if (range.preset === 'any') return true
  if (!iso) return false
  const time = new Date(iso).getTime()
  if (range.preset !== 'custom') return time >= Date.now() - Number(range.preset) * 86_400_000
  if (range.from && time < new Date(`${range.from}T00:00:00`).getTime()) return false
  return !range.to || time <= new Date(`${range.to}T23:59:59.999`).getTime()
}

export function DateFilter({ value, onChange, label }: { value: DateRange; onChange: (value: DateRange) => void; label: string }) {
  return (
    <>
      <select
        className="select"
        aria-label={label}
        value={value.preset}
        onChange={(event) => onChange({ ...value, preset: event.target.value as DateRange['preset'] })}
      >
        <option value="any">Any date</option>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option>
        <option value="custom">Choose dates</option>
      </select>
      {value.preset === 'custom' && (
        <span className="date-pair">
          <input type="date" className="input" aria-label="From" value={value.from} max={value.to || undefined}
            onChange={(event) => onChange({ ...value, from: event.target.value })} />
          <span>to</span>
          <input type="date" className="input" aria-label="To" value={value.to} min={value.from || undefined}
            onChange={(event) => onChange({ ...value, to: event.target.value })} />
        </span>
      )}
    </>
  )
}
