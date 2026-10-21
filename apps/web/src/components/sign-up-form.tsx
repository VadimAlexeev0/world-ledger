import { useForm } from "@tanstack/react-form";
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

const FIELDS = [
  { name: "name", label: "Name", type: "text", autoComplete: "name" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  {
    name: "password",
    label: "Password",
    type: "password",
    autoComplete: "new-password",
  },
] as const;

const SignUpForm = ({ onSwitchToSignIn }: { onSwitchToSignIn: () => void }) => {
  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
      name: "",
    },
    onSubmit: async ({ value }) => {
      await authClient.signUp.email(
        {
          email: value.email,
          password: value.password,
          name: value.name,
          callbackURL: window.location.origin,
        },
        {
          onSuccess: () => {
            onSwitchToSignIn();
            notify.success("Check your email to verify your address");
          },
          onError: (error) => {
            notify.error(error.error.message || error.error.statusText);
          },
        }
      );
    },
    validators: {
      onSubmit: z.object({
        name: z.string().min(2, "A name has at least 2 characters"),
        email: z.email("Enter an email address"),
        password: z.string().min(8, "A password has at least 8 characters"),
      }),
    },
  });

  return (
    <AuthFrame
      title="Join"
      note="World Ledger is by invitation. Use the address your invitation was sent to."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-5"
      >
        {FIELDS.map((f) => (
          <form.Field key={f.name} name={f.name}>
            {(field) => (
              <AuthField
                label={f.label}
                htmlFor={field.name}
                errors={messagesOf(field.state.meta.errors)}
              >
                <input
                  id={field.name}
                  name={field.name}
                  type={f.type}
                  autoComplete={f.autoComplete}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  className={FIELD_INPUT}
                />
              </AuthField>
            )}
          </form.Field>
        ))}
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
              {isSubmitting ? "Joining" : "Join"}
            </PrimaryButton>
          )}
        </form.Subscribe>
      </form>
      <div className="mt-6">
        <TextButton onClick={onSwitchToSignIn}>
          Already joined? Sign in
        </TextButton>
      </div>
    </AuthFrame>
  );
};

export default SignUpForm;
