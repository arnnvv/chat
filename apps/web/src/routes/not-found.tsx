import { useEffect } from "react";

export function NotFound() {
  useEffect(() => {
    const previous = document.title;
    document.title = "404: This page could not be found.";
    return () => {
      document.title = previous;
    };
  }, []);
  return (
    <div className="flex h-screen flex-col items-center justify-center text-center">
      <div>
        <h1 className="mr-5 inline-block border-r border-black/30 pr-[23px] align-top text-2xl/[49px] font-medium">
          404
        </h1>
        <div className="inline-block">
          <h2 className="text-sm/[49px] font-normal">
            This page could not be found.
          </h2>
        </div>
      </div>
    </div>
  );
}
