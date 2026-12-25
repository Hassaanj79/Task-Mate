"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { Notice } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { savePipeline } from "@/lib/actions/crm";

const STARTER = {
  name: "Sales",
  stages: [
    { name: "New", probability: 10 },
    { name: "Contacted", probability: 20 },
    { name: "Demo booked", probability: 40 },
    { name: "Free trial", probability: 70 },
    { name: "Won", kind: "won", probability: 100 },
    { name: "Lost", kind: "lost", probability: 0 },
  ],
};

export function NoPipeline() {
  const { orgSlug, isAdmin } = useCrm();
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    const { error } = await savePipeline(orgSlug, null, STARTER);
    setBusy(false);
    if (error) toast.error(error);
  }
  return (
    <div className="p-4 md:p-6">
      <Notice>
        Deals move through the stages of a pipeline, and there isn&apos;t one yet.
        {isAdmin ? (
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" disabled={busy} onClick={add}>
              Add a sales pipeline
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/${orgSlug}/crm/settings`}>Make my own</Link>
            </Button>
          </div>
        ) : (
          " Ask an admin to add one."
        )}
      </Notice>
    </div>
  );
}
