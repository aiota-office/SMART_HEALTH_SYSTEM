import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { LogIn, UserPlus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Logo } from "../app/Layout";
import { Button, ErrorNote, Input, Label, Note } from "../components/ui";
import { api, post } from "../services/api";
import { useAuth } from "../stores/auth";
import type { User } from "../types";

const loginSchema = z.object({ username: z.string().min(1, "Enter your username"), password: z.string().min(1, "Enter your password") });
const setupSchema = z
  .object({
    username: z.string().regex(/^[a-zA-Z0-9_.-]{3,40}$/, "3-40 letters, digits, dot, dash or underscore"),
    full_name: z.string().min(1, "Enter a name"),
    password: z.string().min(10, "At least 10 characters"),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { message: "Passwords do not match", path: ["confirm"] });

type LoginForm = z.infer<typeof loginSchema>;
type SetupForm = z.infer<typeof setupSchema>;

export default function Login() {
  const { token, set } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<unknown>(null);
  const status = useQuery({ queryKey: ["auth-status"], queryFn: () => api<{ needs_setup: boolean; demo_mode: boolean; demo_accounts?: string[] }>("/auth/status") });
  const login = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });
  const setup = useForm<SetupForm>({ resolver: zodResolver(setupSchema) });

  if (token) return <Navigate to={(location.state as { from?: string } | null)?.from ?? "/dashboard"} replace />;

  const done = (r: { token: string; user: User }) => {
    set(r.token, r.user);
    navigate("/dashboard");
  };

  return (
    <div className="flex min-h-full items-center justify-center scope-grid p-4">
      <div className="glass w-full max-w-md rounded-2xl border border-line p-6">
        <div className="mb-6">
          <Logo />
        </div>
        {status.data?.needs_setup ? (
          <form
            className="space-y-3"
            onSubmit={setup.handleSubmit(async ({ confirm: _c, ...data }) => {
              setError(null);
              try {
                done(await post("/auth/setup", data));
              } catch (e) {
                setError(e);
              }
            })}
          >
            <h1 className="text-xl font-semibold">Create the administrator account</h1>
            <Note>This first-time setup is only accepted from the Raspberry Pi (or server) itself.</Note>
            <Label error={setup.formState.errors.username?.message}>
              Username <Input autoComplete="username" {...setup.register("username")} />
            </Label>
            <Label error={setup.formState.errors.full_name?.message}>
              Full name <Input {...setup.register("full_name")} />
            </Label>
            <Label error={setup.formState.errors.password?.message}>
              Password <Input type="password" autoComplete="new-password" {...setup.register("password")} />
            </Label>
            <Label error={setup.formState.errors.confirm?.message}>
              Confirm password <Input type="password" autoComplete="new-password" {...setup.register("confirm")} />
            </Label>
            <ErrorNote error={error} />
            <Button type="submit" variant="primary" icon={UserPlus} className="w-full" loading={setup.formState.isSubmitting}>
              Create account
            </Button>
          </form>
        ) : (
          <form
            className="space-y-3"
            onSubmit={login.handleSubmit(async (data) => {
              setError(null);
              try {
                done(await post("/auth/login", data));
              } catch (e) {
                setError(e);
              }
            })}
          >
            <h1 className="text-xl font-semibold">Sign in</h1>
            <Label error={login.formState.errors.username?.message}>
              Username <Input autoComplete="username" autoCapitalize="none" {...login.register("username")} />
            </Label>
            <Label error={login.formState.errors.password?.message}>
              Password <Input type="password" autoComplete="current-password" {...login.register("password")} />
            </Label>
            <ErrorNote error={error ?? status.error} />
            <Button type="submit" variant="primary" icon={LogIn} className="w-full" loading={login.formState.isSubmitting}>
              Sign in
            </Button>
            {status.data?.demo_mode && (
              <Note tone="sim">
                Demo mode is on. Accounts: {status.data.demo_accounts?.join(", ")}. The demo password is set by AIOTA_DEMO_PASSWORD on the server
                (see README). Do not use demo mode in a real deployment.
              </Note>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
