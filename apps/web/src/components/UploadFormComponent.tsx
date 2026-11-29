import {
  Children,
  cloneElement,
  type SubmitEvent,
  isValidElement,
  type ReactNode,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { type ActionResult, isFormControl } from "@/lib/formComtrol";
import { useRouter } from "@/lib/navigation";

type UploadFormProps = {
  children: ReactNode;
  action: (formdata: FormData) => Promise<ActionResult>;
};

export const UploadFormComponent = ({ children, action }: UploadFormProps) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [, setFormState] = useState<ActionResult>({
    success: false,
    message: "",
  });

  const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    startTransition(async () => {
      try {
        const result = await action(formData);
        setFormState(result);

        if (result.success) {
          toast.success("Uploaded", {
            id: "success-toast",
            action: {
              label: "Close",
              onClick: () => toast.dismiss("success-toast"),
            },
          });
        } else {
          toast.error(result.message, {
            id: "error-toast",
            action: {
              label: "Close",
              onClick: () => toast.dismiss("error-toast"),
            },
          });
        }

        void router.refresh();
      } catch {
        toast.error("An unexpected error occurred", {
          id: "error-toast",
          action: {
            label: "Close",
            onClick: () => toast.dismiss("error-toast"),
          },
        });
        void router.refresh();
      }
    });
  };

  const disabledChildren = Children.map(children, (child) => {
    if (isValidElement(child) && isFormControl(child)) {
      return cloneElement(child, { disabled: isPending });
    }
    return child;
  });

  return (
    <form onSubmit={handleSubmit}>
      {disabledChildren}
      {isPending && <Spinner />}
    </form>
  );
};
