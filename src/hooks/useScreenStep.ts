import { useCallback } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

/** Router state on a history step that `open` added for one address parameter. */
type StepState = { ezzyStep?: string } | null | undefined;

/**
 * An inner screen of a phone page kept in the address (`?param=value`), opened as a new
 * history step. The phone's Back key, the browser's Back and the screen's own arrow then all
 * go one screen back (Dec 2026: the owner app's bill lists, bills, stock items and reports
 * changed in screen state only, so the phone's Back jumped out of the whole section).
 *
 * `close` steps back when this page added the step; when the screen was opened straight from
 * a link or the step was replaced, it removes the parameter in place instead.
 */
export function useScreenStep(param: string) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const value = searchParams.get(param);

  const open = useCallback(
    (next: string) => {
      const params = new URLSearchParams(location.search);
      if (params.get(param) === next) return;
      params.set(param, next);
      navigate(
        { pathname: location.pathname, search: `?${params.toString()}` },
        { state: { ezzyStep: param } },
      );
    },
    [location.pathname, location.search, navigate, param],
  );

  const close = useCallback(() => {
    if ((location.state as StepState)?.ezzyStep === param) {
      navigate(-1);
      return;
    }
    const params = new URLSearchParams(location.search);
    if (!params.has(param)) return;
    params.delete(param);
    const rest = params.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : "" }, { replace: true });
  }, [location.pathname, location.search, location.state, navigate, param]);

  return { value, open, close };
}
