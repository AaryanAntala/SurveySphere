/** Two or more choice cards that are native radios: one Tab stop, arrow keys move the pick, a legend names the group. */
export function Choice<T extends string>({
  legend,
  name,
  value,
  onChange,
  options,
  stack,
}: {
  legend: string
  name: string
  value: T
  onChange: (v: T) => void
  options: [T, string, string][] // value, title, one line about it
  stack?: boolean
}) {
  return (
    <fieldset className="choice-group">
      <legend>{legend}</legend>
      <div className={`seg seg-radio${stack ? ' seg-stack' : ''}`}>
        {options.map(([k, title, about]) => (
          <label key={k}>
            <input type="radio" name={name} value={k} checked={value === k} onChange={() => onChange(k)} />
            <b>{title}</b>
            <span>{about}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
