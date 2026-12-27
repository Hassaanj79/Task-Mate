"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/** Asks why a deal is lost before moving it. Render it only while it's open. */
export function LoseDialog({
  stage,
  busy,
  onMove,
  onClose,
}: {
  stage: { name: string };
  busy?: boolean;
  onMove: (reason: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onMove(String(new FormData(e.currentTarget).get("reason")).trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>Move to {stage.name}</DialogTitle>
            <DialogDescription>Why didn&apos;t this deal work out? You can leave it empty.</DialogDescription>
          </DialogHeader>
          <Input name="reason" maxLength={1000} aria-label="Reason" autoFocus />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Move deal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
