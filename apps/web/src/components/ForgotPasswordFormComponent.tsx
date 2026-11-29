import {
  Children,
  cloneElement,
  isValidElement,
  type ReactNode,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import { type ActionResult, isFormControl } from "@/lib/formComtrol";
import { useRouter } from "@/lib/navigation";

export const ForgotPasswordFormComponent = ({
  children,
  action,
}: {
  children: ReactNode;
  action: (_: unknown, formdata: FormData) => Promise<ActionResult>;
}) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [, setFormState] = useState<ActionResult>({
    success: false,
    message: "",
  });

  const handleSubmit = async (formData: FormData) => {
    startTransition(async () => {
      try {
        const result = await action(null, formData);
        setFormState(result);

        if (result.success) {
          toast.success(result.message, {
            id: "success-toast",
            action: {
              label: "Close",
              onClick: () => toast.dismiss("success-toast"),
            },
          });
          const email = formData.get("email") as string;
          router.push(
            `/forgot2/${encodeURI(email).replace(/[?#/]/g, encodeURIComponent)}`,
          );
        } else if (result.message) {
          toast.error(result.message, {
            id: "error-toast",
            action: {
              label: "Close",
              onClick: () => toast.dismiss("error-toast"),
            },
          });
        }
      } catch {
        toast.error("An unexpected error occurred", {
          id: "error-toast",
          action: {
            label: "Close",
            onClick: () => toast.dismiss("error-toast"),
          },
        });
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
    <form action={handleSubmit}>
      {disabledChildren}
      {isPending && <Spinner />}
    </form>
  );
};
