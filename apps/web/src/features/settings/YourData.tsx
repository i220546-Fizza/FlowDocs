import { unwrap } from '@flowdocs/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from '../../app/auth';
import { Button, Card, ErrorNote, Input } from '../../components/ui';

/** Taking a copy of everything, and closing the company. Company Admins only. */
export function YourData() {
  const { user, signOut } = useAuth();
  const [closing, setClosing] = useState(false);
  const download = useMutation({
    mutationFn: () => unwrap(api.GET('/api/v1/company/export', { parseAs: 'blob' })),
    onSuccess: (data) => {
      const url = URL.createObjectURL(data as unknown as Blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'flowdocs-export.zip';
      link.click();
      URL.revokeObjectURL(url);
    },
  });
  const close = useMutation({
    mutationFn: (body: { password: string; company_name: string }) => unwrap(api.POST('/api/v1/company/close', { body })),
    onSuccess: signOut,
  });
  return (
    <>
      <Card className="space-y-3">
        <h2 className="font-semibold">Export</h2>
        <p className="text-sm text-muted">One ZIP with spreadsheets of your records and the files you uploaded. Passwords are not included.</p>
        <ErrorNote error={download.error} />
        <Button variant="secondary" busy={download.isPending} onClick={() => download.mutate()}>Download export</Button>
      </Card>
      <Card className="mt-4 space-y-3">
        <h2 className="font-semibold">Close this company</h2>
        <p className="text-sm text-muted">
          Everyone is signed out at once. After a waiting period all records and files are deleted for good. Export first.
        </p>
        {closing ? (
          <form
            className="max-w-sm space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              close.mutate({ password: String(form.get('password')), company_name: String(form.get('company_name')) });
            }}
          >
            <Input label={`Type the company name, ${user?.company_name}`} name="company_name" required />
            <Input label="Your password" name="password" type="password" required />
            <ErrorNote error={close.error} />
            <div className="flex gap-2">
              <Button type="submit" variant="danger" busy={close.isPending}>Close the company</Button>
              <Button variant="ghost" onClick={() => setClosing(false)}>Cancel</Button>
            </div>
          </form>
        ) : (
          <Button variant="danger" onClick={() => setClosing(true)}>Close company…</Button>
        )}
      </Card>
    </>
  );
}
