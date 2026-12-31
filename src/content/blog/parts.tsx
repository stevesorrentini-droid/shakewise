import type { ReactNode } from 'react';

/** The few pieces articles are written with, so every one looks the same. */

export function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-6 font-serif text-3xl text-cream">{children}</h2>;
}

/** A formula or a worked sum, set apart from the text. */
export function Sum({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-line bg-panel px-5 py-4 text-cream tabular-nums">{children}</p>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-brass">{children}</ul>;
}

/** A small table. The first column names the row; the rest are numbers, aligned right. */
export function Table({ label, head, rows, total }: { label: string; head: string[]; rows: string[][]; total?: string[] }) {
  const align = (i: number) => (i === 0 ? 'text-left' : 'text-right');
  return (
    <div className="overflow-x-auto rounded-2xl border border-line" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full text-sm tabular-nums">
        <thead className="bg-panel text-cream">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-3 py-3 font-medium sm:px-4 ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {[...rows, ...(total ? [total] : [])].map((row) => (
            <tr key={row[0]} className={row === total ? 'font-medium text-cream' : ''}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row" className="px-3 py-3 text-left font-medium text-cream sm:px-4">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className="px-3 py-3 text-right sm:px-4">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
