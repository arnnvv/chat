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
    <div class="not-found">
      <div>
        <h1 class="not-found-code">404</h1>
        <div class="not-found-body">
          <h2 class="not-found-text">This page could not be found.</h2>
        </div>
      </div>
    </div>
  );
}
