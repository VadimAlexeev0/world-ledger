import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useState } from "react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import Field from "@/components/field";
import { Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import { authClient } from "@/lib/auth-client";
import { formatStamp, oneOf } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const roles = ["reader", "admin"] as const;
type Role = (typeof roles)[number];

const USERS_KEY = ["auth", "admin", "users"] as const;
const USER_LIMIT = 200;

const unwrap = async <T,>(
  promise: Promise<{ data: T | null; error: { message?: string } | null }>
): Promise<T> => {
  const { data, error } = await promise;
  if (error || data === null) {
    throw new Error(error?.message ?? "Request failed");
  }
  return data;
};

const Invites = () => {
  const id = useId();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("reader");
  const invites = useQuery(orpc.admin.invites.list.queryOptions());
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orpc.admin.invites.key() });
  const create = useMutation(
    orpc.admin.invites.create.mutationOptions({
      onSuccess: async () => {
        setEmail("");
        toast.success("Invited");
        await refresh();
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const remove = useMutation(
    orpc.admin.invites.remove.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(error.message),
    })
  );

  return (
    <>
      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ email: email.trim(), role });
        }}
      >
        <Field
          label="Email"
          htmlFor={`${id}-email`}
          className="min-w-56 flex-1"
        >
          <Input
            id={`${id}-email`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Role" htmlFor={`${id}-role`}>
          <NativeSelect
            id={`${id}-role`}
            value={role}
            onChange={(e) => setRole(oneOf(roles, e.target.value) ?? "reader")}
            className="w-28"
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Button type="submit" size="sm" disabled={create.isPending}>
          Invite
        </Button>
      </form>
      {invites.isPending ? <TableSkeleton rows={2} /> : null}
      {invites.isError ? <EmptyState title="Invites unavailable" /> : null}
      {invites.data?.length === 0 ? <EmptyState title="No invites" /> : null}
      {invites.data && invites.data.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invites.data.map((invite) => (
              <TableRow key={invite.email}>
                <TableCell className="font-mono">{invite.email}</TableCell>
                <TableCell>{invite.role}</TableCell>
                <TableCell className="text-muted-foreground font-mono text-[11px]">
                  {formatStamp(invite.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ email: invite.email })}
                  >
                    Remove
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </>
  );
};

const Users = () => {
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const users = useQuery({
    queryKey: USERS_KEY,
    queryFn: () =>
      unwrap(authClient.admin.listUsers({ query: { limit: USER_LIMIT } })),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: USERS_KEY });
  const setRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      // The client plugin only types better-auth's default roles; the server defines reader and admin.
      unwrap(authClient.admin.setRole({ userId, role: role as "admin" })),
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });
  const ban = useMutation({
    mutationFn: ({ userId, banned }: { userId: string; banned: boolean }) =>
      unwrap(
        banned
          ? authClient.admin.unbanUser({ userId })
          : authClient.admin.banUser({ userId })
      ),
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });

  if (users.isPending) {
    return <TableSkeleton rows={3} />;
  }
  if (users.isError) {
    return <EmptyState title="Users unavailable" />;
  }
  if (users.data.users.length === 0) {
    return <EmptyState title="No users" />;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Joined</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.data.users.map((user) => {
          const self = user.id === session?.user.id;
          const banned = Boolean(user.banned);
          return (
            <TableRow key={user.id} className={cn(banned && "opacity-60")}>
              <TableCell>
                {user.name}
                {banned ? (
                  <span className="smallcaps text-trust-doubtful ml-2 text-[10px]">
                    Banned
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="font-mono">{user.email}</TableCell>
              <TableCell className="text-muted-foreground font-mono text-[11px]">
                {formatStamp(new Date(user.createdAt))}
              </TableCell>
              <TableCell>
                <label htmlFor={`role-${user.id}`} className="sr-only">
                  Role for {user.email}
                </label>
                <NativeSelect
                  id={`role-${user.id}`}
                  value={user.role ?? "reader"}
                  disabled={self || setRole.isPending}
                  onChange={(e) => {
                    const role = oneOf(roles, e.target.value);
                    if (role) {
                      setRole.mutate({ userId: user.id, role });
                    }
                  }}
                  className="w-28"
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </NativeSelect>
              </TableCell>
              <TableCell className="text-right">
                <Button
                  size="xs"
                  variant={banned ? "outline" : "destructive"}
                  disabled={self || ban.isPending}
                  onClick={() => ban.mutate({ userId: user.id, banned })}
                >
                  {banned ? "Unban" : "Ban"}
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};

const UsersPage = () => (
  <>
    <AdminTitle title="Users" />
    <Section title="Invites" className="mt-0">
      <Invites />
    </Section>
    <Section title="Accounts">
      <Users />
    </Section>
  </>
);

export const Route = createFileRoute("/_auth/admin/users")({
  component: UsersPage,
});
