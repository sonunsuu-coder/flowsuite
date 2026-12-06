import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Button } from '../components/ui';

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <Compass className="h-7 w-7" />
      </div>
      <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.25em] text-brand-600">
        404 · Not found
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
        This page does not exist
      </h1>
      <p className="mt-2 max-w-sm text-sm text-slate-500">
        The page may have moved, or the link you followed is incorrect. Head back to your workspace
        to continue.
      </p>
      <Link to="/dashboard" className="mt-6">
        <Button>
          <ArrowLeft className="h-4 w-4" />
          Back to dashboard
        </Button>
      </Link>
    </div>
  );
}
