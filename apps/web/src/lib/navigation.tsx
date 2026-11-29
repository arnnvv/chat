import {
  useLocation,
  useRouter as useTanStackRouter,
} from "@tanstack/react-router";
import { type AnchorHTMLAttributes, type MouseEvent, useMemo } from "react";

export function useRouter() {
  const router = useTanStackRouter();
  return useMemo(
    () => ({
      push: (href: string) => router.history.push(href),
      replace: (href: string) => router.history.replace(href),
      refresh: () => router.invalidate(),
    }),
    [router],
  );
}

export const usePathname = () => useLocation().pathname;

export function Link({
  href,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const router = useRouter();
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    router.push(href);
  };
  return <a href={href} onClick={follow} {...props} />;
}
