import { useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';

/** Longest text a filter reads from the address (names go up to 100). */
const MAX_VALUE_LENGTH = 100;

/** Marks the navigations made here, which must not overwrite newer typing. */
const FILTER_WRITE = 'filter-write';

type Values<Key extends string> = Record<Key, string>;

function readValues<Key extends string>(search: string, keys: readonly Key[]) {
  const params = new URLSearchParams(search);
  return Object.fromEntries(
    keys.map((key) => [
      key,
      (params.get(key) ?? '').slice(0, MAX_VALUE_LENGTH),
    ]),
  ) as Values<Key>;
}

/**
 * List filters kept in the address (`?busca=luz`), so leaving the page and
 * coming back restores them. An empty value is left out of the address.
 *
 * The values also live in local state: the router commits its updates later
 * than a keystroke, and a controlled input cannot wait for that.
 */
export function useUrlFilters<Key extends string>(keys: readonly Key[]) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [state, setState] = useState(() => ({
    locationKey: location.key,
    values: readValues(location.search, keys),
  }));

  let { values } = state;
  if (location.key !== state.locationKey) {
    const ownWrite =
      navigationType === 'REPLACE' && location.state === FILTER_WRITE;
    if (!ownWrite) values = readValues(location.search, keys);
    setState({ locationKey: location.key, values });
  }

  function update(patch: Partial<Values<Key>>) {
    const next = { ...values, ...patch };
    setState({ locationKey: location.key, values: next });

    const params = new URLSearchParams(location.search);
    for (const key of keys) {
      if (next[key]) params.set(key, next[key]);
      else params.delete(key);
    }
    void navigate(
      { search: params.toString() },
      { replace: true, preventScrollReset: true, state: FILTER_WRITE },
    );
  }

  return [values, update] as const;
}
