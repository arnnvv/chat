import { Repeat } from "solid-js";

export function Skeleton(props: {
  width?: number;
  height: number;
  circle?: boolean;
  borderRadius?: number;
  count?: number;
  class?: string;
  containerClass?: string;
}) {
  const px = (value?: number) => (value === undefined ? undefined : `${value}px`);
  return (
    <span class={props.containerClass} aria-live="polite" aria-busy="true">
      <Repeat count={props.count ?? 1}>
        {() => (
          <>
            <span
              class={["loading-skeleton", props.class]}
              style={{
                width: px(props.width),
                height: px(props.height),
                "border-radius": props.circle ? "50%" : px(props.borderRadius),
              }}
            >
              {"‌"}
            </span>
            <br />
          </>
        )}
      </Repeat>
    </span>
  );
}
