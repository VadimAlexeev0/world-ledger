import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/toast";

import {
  AuthField,
  AuthFrame,
  FIELD_INPUT,
  messagesOf,
  PrimaryButton,
  TextButton,
} from "./auth-frame";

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
          },
          onError: (error) => {
            notify.error(error.error.message || error.error.statusText);
          },
        }
      );
    },
    validators: {
      onSubmit: z.object({
        email: z.email("Enter an email address"),
        password: z.string().min(8, "A password has at least 8 characters"),
      }),
    },
  });

  return (
    <AuthFrame title="Sign in">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-5"
      >
        <form.Field name="email">
          {(field) => (
            <AuthField
              label="Email"
              htmlFor={field.name}
              errors={messagesOf(field.state.meta.errors)}
            >
              <input
                id={field.name}
                name={field.name}
                type="email"
                autoComplete="email"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                className={FIELD_INPUT}
              />
            </AuthField>
          )}
        </form.Field>
        <form.Field name="password">
          {(field) => (
            <AuthField
              label="Password"
              htmlFor={field.name}
              errors={messagesOf(field.state.meta.errors)}
            >
              <input
                id={field.name}
                name={field.name}
                type="password"
                autoComplete="current-password"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                className={FIELD_INPUT}
              />
            </AuthField>
          )}
        </form.Field>
        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
          })}
        >
          {({ canSubmit, isSubmitting }) => (
            <PrimaryButton
              disabled={!canSubmit || isSubmitting}
              className="mt-2"
            >
              {isSubmitting ? "Signing in" : "Sign in"}
            </PrimaryButton>
          )}
        </form.Subscribe>
      </form>
      <div className="mt-6 flex items-center justify-between">
        <TextButton onClick={onForgotPassword}>Forgot password</TextButton>
        <TextButton onClick={onSwitchToSignUp}>Have an invite? Join</TextButton>
      </div>
    </AuthFrame>
  );
};

export default SignInForm;
