type ClassName =
  | string
  | false
  | null
  | undefined
  | Record<string, boolean | undefined>;

/** Joins the names that apply. */
export const cn = (...names: ClassName[]) =>
  names
    .flatMap((name) =>
      name && typeof name === "object"
        ? Object.keys(name).filter((key) => name[key])
        : name || [],
    )
    .join(" ");

export const chatHrefConstructor = (id1: number, id2: number) => {
  const sortedIds: number[] = [id1, id2].sort();
  return `${sortedIds[0]}--${sortedIds[1]}`;
};

export const toPusherKey = (key: string) => key.replace(/:/g, "__");
