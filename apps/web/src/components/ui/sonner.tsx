import { Toaster as Sonner } from "solid-sonner";

export const Toaster = () => (
  <Sonner
    theme="system"
    class="toaster"
    richColors
    toastOptions={{
      classes: {
        toast: "toast",
        description: "toast-description",
        actionButton: "toast-action",
        cancelButton: "toast-cancel",
      },
    }}
  />
);
