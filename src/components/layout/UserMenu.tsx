import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { LogOut, Settings, ShieldCheck } from "lucide-react";
import { FamilyAvatar } from "@/components/family/FamilyAvatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { endSession, useSession } from "@/features/session/session";
import { useActiveCircle } from "@/hooks/use-circle";
import { profileQuery } from "@/services/queries";

export function UserMenu() {
  const session = useSession();
  const queryClient = useQueryClient();
  const { data: profile } = useQuery({ ...profileQuery(), enabled: Boolean(session) });
  const { canAdmin } = useActiveCircle();
  const navigate = useNavigate();
  const name = profile?.displayName || session?.displayName || "You";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex size-11 cursor-pointer items-center justify-center rounded-full"
      >
        <FamilyAvatar name={name} />
        <span className="sr-only">Your account</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-[15px]">{name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{session?.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-11 text-[15px]">
          <Link to="/app/settings">
            <Settings aria-hidden="true" />
            Settings
          </Link>
        </DropdownMenuItem>
        {canAdmin ? (
          <DropdownMenuItem asChild className="min-h-11 text-[15px]">
            <Link to="/app/admin">
              <ShieldCheck aria-hidden="true" />
              Circle admin
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="min-h-11 text-[15px]"
          onSelect={() => {
            queryClient.clear();
            endSession();
            void navigate({ to: "/" });
          }}
        >
          <LogOut aria-hidden="true" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
