import type { ExternalToast } from "sonner";

// Toasts load their library (about 9KB gzipped) when the first one shows, not with every page:
// they only report a failed refresh or the outcome of an owner's action (design.md §11.3).

const show = async (
  kind: "success" | "error",
  message: string,
  options?: ExternalToast
): Promise<void> => {
  const { toast } = await import("sonner");
  toast[kind](message, options);
};

export const notify = {
  success: (message: string, options?: ExternalToast): void => {
    void show("success", message, options);
  },
  error: (message: string, options?: ExternalToast): void => {
    void show("error", message, options);
  },
};
