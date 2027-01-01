import { useState } from 'react';
import { useLocation } from 'react-router';

/**
 * Open state of a layer that outlives the page, like the menus of the layout.
 * It belongs to the history entry where it opened: "back" closes it, and
 * returning to that entry later does not bring it back.
 */
export function useOpenUntilNavigation() {
  const { key } = useLocation();
  const [openAt, setOpenAt] = useState<string | null>(null);
  if (openAt !== null && openAt !== key) setOpenAt(null);

  return [
    openAt === key,
    (open: boolean) => setOpenAt(open ? key : null),
  ] as const;
}
