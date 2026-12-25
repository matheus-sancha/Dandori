import { Button } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { PersonIcon } from "@/ui/icons";
import { showHeldBy, type HeldBy } from "./held-by";

/** What a view shows when it has tasks, and none of them is held by those that it is limited to. */
export const NothingHeld = ({ heldBy }: { heldBy: HeldBy }) => (
  <EmptyState
    icon={<PersonIcon />}
    title={heldBy === "people" ? "No tasks held by people" : "No tasks held by agents"}
    action={
      <Button type="button" onClick={() => showHeldBy(undefined)}>
        Show all tasks
      </Button>
    }
  >
    This view shows only tasks that {heldBy === "people" ? "a person" : "an agent"} is assigned to.
  </EmptyState>
);
