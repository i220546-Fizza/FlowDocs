import { Button } from './ui';

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  if (total <= size) return null;
  return (
    <nav aria-label="Pages" className="mt-3 flex items-center justify-end gap-3 text-sm">
      <span className="text-muted">
        {(page - 1) * size + 1}-{Math.min(page * size, total)} of {total}
      </span>
      <Button variant="secondary" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <Button variant="secondary" disabled={page * size >= total} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}
