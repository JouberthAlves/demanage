import { useEffect, useState } from 'react';
import { useNavigation } from 'react-router';

/** Fast loads finish before this, so the bar never flashes. */
const DELAY_MS = 150;

function Bar() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div className='fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-foreground motion-reduce:animate-none'>
      <span className='sr-only'>Carregando</span>
    </div>
  );
}

/** Answers the tap while the file of a page, or of a dialog, downloads. */
export function PendingBar({ loading }: { loading: boolean }) {
  const navigating = useNavigation().state !== 'idle';
  return <div role='status'>{loading || navigating ? <Bar /> : null}</div>;
}
