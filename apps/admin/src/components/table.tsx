import type { ReactNode } from "react";

/**
 * A table from 1024 px on. Below, every row is a block, and each value says what it is. The roles are written out, because
 * browsers forget them when the display changes.
 */
export function Table({ label, columns, rows }: { label: string; columns: readonly string[]; rows: readonly { key: string; cells: readonly ReactNode[] }[] }) {
  return (
    <table role="table" aria-label={label} className="table-rows">
      <thead role="rowgroup"><tr role="row">{columns.map((column) => <th key={column} role="columnheader" scope="col">{column}</th>)}</tr></thead>
      <tbody role="rowgroup">
        {rows.map(({ key, cells }) => (
          <tr key={key} role="row">
            {cells.map((cell, i) => (i === 0
              ? <th key={i} role="rowheader" scope="row">{cell}</th>
              : <td key={i} role="cell"><span aria-hidden="true" className="cell-label">{columns[i]}</span><div className="min-w-0 break-words">{cell}</div></td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
