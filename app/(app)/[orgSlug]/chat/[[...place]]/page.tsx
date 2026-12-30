import type { Metadata } from "next";
import { ChatScreen } from "@/components/chat/screen";
import { requireModule } from "@/lib/auth";

export const metadata: Metadata = { title: "Chat" };

export default async function ChatPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  await requireModule((await params).orgSlug, "chat");
  return <ChatScreen />;
}
