import { onSettled } from "solid-js";

export function NotFound() {
  onSettled(() => {
    const previous = document.title;
    document.title = "404: This page could not be found.";
    return () => {
      document.title = previous;
    };
  });
  return (
    <div class="flex min-h-64 flex-1 flex-col items-center justify-center p-4 text-center md:h-full">
      <div>
        <h1 class="mr-5 inline-block border-r border-input pr-5.75 align-top text-2xl/[49px] font-medium">
          404
        </h1>
        <div class="inline-block">
          <h2 class="text-sm/[49px] font-normal text-muted-foreground">
            This page could not be found.
          </h2>
        </div>
      </div>
    </div>
  );
}
