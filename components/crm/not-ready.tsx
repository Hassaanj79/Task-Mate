import { Notice } from "@/components/reports/parts";

export const NotReady = ({ what, migration = "0033" }: { what: string; migration?: string }) => (
  <Notice>{what} isn&apos;t set up yet. Someone with access to the database needs to apply migration {migration}.</Notice>
);
