import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { Label } from "@world-ledger/ui/components/label";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";

import Loader from "./loader";

const SignInForm = ({
  onSwitchToSignUp,
  onForgotPassword,
}: {
  onSwitchToSignUp: () => void;
  onForgotPassword: () => void;
}) => {
  const navigate = useNavigate({
    from: "/",
  });
  const { isPending } = authClient.useSession();

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      await authClient.signIn.email(
        {
          email: value.email,
          password: value.password,
          callbackURL: window.location.origin,
        },
        {
          onSuccess: () => {
            navigate({
              to: "/",
            });
            notify.success("Sign in successful");
          },
          onError: (error) => {
            notify.error(error.error.message || error.error.statusText);
          },
        }
      );
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Invalid email address"),
        password: z.string().min(8, "Password must be at least 8 characters"),
      }),
    },
  });

  if (isPending) {
    return <Loader />;
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-sm px-4 pb-16">
      <p className="smallcaps text-muted-foreground mb-2 text-center">
        World Ledger
      </p>
      <h1 className="border-rule font-display mb-8 border-b-2 pb-4 text-center text-4xl font-semibold">
        Sign in
      </h1>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-4"
      >
        <div>
          <form.Field name="email">
            {(field) => (
              <div className="space-y-2">
                <Label
                  htmlFor={field.name}
                  className="smallcaps text-muted-foreground text-[10px]"
                >
                  Email
                </Label>
                <Input
                  id={field.name}
                  name={field.name}
                  type="email"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
                {field.state.meta.errors.map((error) => (
                  <p key={error?.message} className="text-destructive text-xs">
                    {error?.message}
                  </p>
                ))}
              </div>
            )}
          </form.Field>
        </div>

        <div>
          <form.Field name="password">
            {(field) => (
              <div className="space-y-2">
                <Label
                  htmlFor={field.name}
                  className="smallcaps text-muted-foreground text-[10px]"
                >
                  Password
                </Label>
                <Input
                  id={field.name}
                  name={field.name}
                  type="password"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
                {field.state.meta.errors.map((error) => (
                  <p key={error?.message} className="text-destructive text-xs">
                    {error?.message}
                  </p>
                ))}
              </div>
            )}
          </form.Field>
        </div>

        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
          })}
        >
          {({ canSubmit, isSubmitting }) => (
            <Button
              type="submit"
              className="h-9 w-full"
              disabled={!canSubmit || isSubmitting}
            >
              {isSubmitting ? "Submitting" : "Sign in"}
            </Button>
          )}
        </form.Subscribe>
      </form>

      <div className="mt-4 flex flex-col items-center">
        <Button
          variant="link"
          onClick={onSwitchToSignUp}
          className="text-muted-foreground hover:text-foreground"
        >
          Have an invite? Sign up
        </Button>
        <Button
          variant="link"
          onClick={onForgotPassword}
          className="text-muted-foreground hover:text-foreground"
        >
          Forgot password
        </Button>
      </div>
    </div>
  );
};

export default SignInForm;
