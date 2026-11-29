// Drawings from Lucide 1.84.0 (ISC license, https://lucide.dev).
import type { JSX } from "@solidjs/web";

export interface IconProps {
  class?: string;
}

function Svg(props: IconProps & { name: string; children: JSX.Element }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={["lucide", `lucide-${props.name}`, props.class]}
    >
      {props.children}
    </svg>
  );
}

export function ArrowLeft(props: IconProps) {
  return (
    <Svg name="arrow-left" class={props.class}>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </Svg>
  );
}

export function AtSign(props: IconProps) {
  return (
    <Svg name="at-sign" class={props.class}>
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
    </Svg>
  );
}

export function Check(props: IconProps) {
  return (
    <Svg name="check" class={props.class}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

export function ChevronRight(props: IconProps) {
  return (
    <Svg name="chevron-right" class={props.class}>
      <path d="m9 18 6-6-6-6" />
    </Svg>
  );
}

export function KeyRound(props: IconProps) {
  return (
    <Svg name="key-round" class={props.class}>
      <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
      <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
    </Svg>
  );
}

export function Loader2(props: IconProps) {
  return (
    <Svg name="loader-circle" class={props.class}>
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </Svg>
  );
}

export function Lock(props: IconProps) {
  return (
    <Svg name="lock" class={props.class}>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </Svg>
  );
}

export function LogOut(props: IconProps) {
  return (
    <Svg name="log-out" class={props.class}>
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    </Svg>
  );
}

export function ShieldAlert(props: IconProps) {
  return (
    <Svg name="shield-exclamation-point" class={props.class}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </Svg>
  );
}

export function ShieldCheck(props: IconProps) {
  return (
    <Svg name="shield-check" class={props.class}>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </Svg>
  );
}

export function Upload(props: IconProps) {
  return (
    <Svg name="upload" class={props.class}>
      <path d="M12 3v12" />
      <path d="m17 8-5-5-5 5" />
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    </Svg>
  );
}

export function User(props: IconProps) {
  return (
    <Svg name="user" class={props.class}>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </Svg>
  );
}

export function UserPlus(props: IconProps) {
  return (
    <Svg name="user-plus" class={props.class}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" x2="19" y1="8" y2="14" />
      <line x1="22" x2="16" y1="11" y2="11" />
    </Svg>
  );
}

export function X(props: IconProps) {
  return (
    <Svg name="x" class={props.class}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </Svg>
  );
}
