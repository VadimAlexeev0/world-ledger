import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@world-ledger/ui/components/dropdown-menu";
import { Skeleton } from "@world-ledger/ui/components/skeleton";

import { authClient } from "@/lib/auth-client";

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

const UserMenu = () => {
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return <Skeleton className="size-8" />;
  }

  if (!session) {
    return (
      <Button variant="outline" size="sm" render={<Link to="/login" />}>
        Sign in
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="icon"
            className="font-mono text-[11px]"
            aria-label="Account"
          />
        }
      >
        {initials(session.user.name) || "·"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-popover w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="text-foreground block">{session.user.name}</span>
            <span className="block font-mono text-[11px]">
              {session.user.email}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              authClient.signOut({
                fetchOptions: {
                  onSuccess: () => {
                    navigate({ to: "/login" });
                  },
                },
              });
            }}
          >
            Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default UserMenu;
