import './charts.css';

export type StackTone = 'light' | 'royal' | 'green' | 'grey' | 'cyan';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Horizontal stacked bars, one row per item. Every row's length is in proportion to the biggest row's total;
 * the parts inside a row are in the order of `parts`. A row with `onClick` is a button.
 */
export function StackedBars(props: {
  rows: readonly { name: string; parts: readonly number[]; right?: string; onClick?: () => void }[];
  parts: readonly { name: string; tone: StackTone }[];
  label: string;
  empty: string;
}) {
  const { rows, parts, label, empty } = props;
  const max = Math.max(0, ...rows.map((r) => sum(r.parts)));
  if (rows.length === 0 || max === 0) {
    return (
      <div className="chart">
        <p className="chart-empty">{empty}</p>
      </div>
    );
  }

  const describe = (r: { name: string; parts: readonly number[] }) => {
    const bits = parts
      .map((p, i) => ({ p, v: r.parts[i] ?? 0 }))
      .filter((x) => x.v > 0)
      .map((x) => `${x.v} ${x.p.name.toLowerCase()}`);
    return `${r.name}: ${sum(r.parts)} in all${bits.length > 0 ? ` (${bits.join(', ')})` : ''}`;
  };

  return (
    <div className="chart">
      <div className="sbars" role="img" aria-label={`${label}. ${rows.map(describe).join('; ')}.`}>
        {rows.map((r) => {
          const total = sum(r.parts);
          const inner = (
            <>
              <span className="sbars-name" title={r.name}>
                {r.name}
              </span>
              <span className="sbars-track">
                {parts.map((p, i) => {
                  const v = r.parts[i] ?? 0;
                  if (v <= 0) return null;
                  return (
                    <span
                      key={p.name}
                      className={`sbars-seg tone-${p.tone}`}
                      style={{ width: `${(v / max) * 100}%` }}
                      title={`${v} ${p.name.toLowerCase()}`}
                    />
                  );
                })}
              </span>
              <span className="sbars-right">{r.right ?? String(total)}</span>
            </>
          );
          return r.onClick ? (
            <button key={r.name} type="button" className="sbars-row sbars-btn" aria-label={describe(r)} onClick={r.onClick}>
              {inner}
            </button>
          ) : (
            <div key={r.name} className="sbars-row">
              {inner}
            </div>
          );
        })}
      </div>

      <ul className="chart-legend">
        {parts.map((p) => (
          <li key={p.name}>
            <span className={`chart-swatch tone-${p.tone}`} aria-hidden="true" />
            {p.name}
          </li>
        ))}
      </ul>

      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            {parts.map((p) => (
              <th scope="col" key={p.name}>
                {p.name}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <th scope="row">{r.name}</th>
              {parts.map((p, i) => (
                <td key={p.name}>{r.parts[i] ?? 0}</td>
              ))}
              <td>{sum(r.parts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
