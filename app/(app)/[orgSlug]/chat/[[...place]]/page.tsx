import type { Metadata } from "next";
import { ChatScreen } from "@/components/chat/screen";

export const metadata: Metadata = { title: "Chat" };

export default function ChatPage() {
  return <ChatScreen />;
}
