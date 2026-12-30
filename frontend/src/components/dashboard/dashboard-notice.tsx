import { Button } from '@/components/ui/button';

type DashboardNoticeProps = {
  /** Set only when the request failed: shows the way to try again. */
  onRetry?: () => void;
  retrying?: boolean;
  children: string;
};

/** Loading or failed state of the page, or of one of its parts. */
export function DashboardNotice({
  onRetry,
  retrying,
  children,
}: DashboardNoticeProps) {
  return (
    <div
      role={onRetry ? 'alert' : 'status'}
      className='space-y-3 rounded-2xl bg-card p-5'
    >
      <p className='text-sm font-medium'>{children}</p>
      {onRetry ? (
        <Button
          variant='outline'
          className='max-md:h-11'
          disabled={retrying}
          onClick={onRetry}
        >
          Tentar novamente
        </Button>
      ) : null}
    </div>
  );
}
