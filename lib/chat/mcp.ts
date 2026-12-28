import "server-only";
import { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { invalid } from "@/lib/api/errors";
import { person } from "@/lib/api/schemas";
import { findMembers, getMe, listMembers, must, same } from "@/lib/api/service";
import { encode } from "@/lib/chat/text";
import type { AddTool } from "@/lib/crm/mcp";

// Team chat for the MCP server: sending only (migration 0066). What people
// wrote can't be read through it.

const channels = async (ctx: ApiContext) => must(await ctx.db.rpc("mcp_chat_channels", { p_org: ctx.orgId }));

export function addChatTools(tool: AddTool, ctx: ApiContext) {
  // The channels are only of use for sending.
  if (!ctx.canWrite) return;
  tool("read", "list_chat_channels", "Team chat channels a message can be sent to. Only those with joined true accept one.", {}, async () => ({
    data: await channels(ctx),
  }));
  tool(
    "write",
    "send_chat_message",
    "Send a message in team chat, in the name of whoever made this connection. Give either channel or people. It goes out right away and notifies people, and can't be taken back from here.",
    {
      channel: z.string().trim().min(1).max(100).optional().describe("The channel's name or id."),
      people: z.array(person).min(1).max(8).optional().describe("Sends a direct message to these members, all in one conversation."),
      text: z
        .string()
        .trim()
        .min(1)
        .max(11_000)
        .describe(
          "*bold*, _italic_, ~strike~, `code` and > quotes work. @ and a member's full name tags them, @everyone tags all: only when asked to. The url of a task, deal, company or contact shows as a card.",
        ),
    },
    async ({ channel, people, text }) => {
      if (!channel === !people) throw invalid("Give either channel or people.");
      const [to, members, me, found] = await Promise.all([
        people ? findMembers(ctx, people) : null,
        listMembers(ctx),
        getMe(ctx),
        channel ? channels(ctx) : [],
      ]);
      const wanted = channel?.replace(/^#/, "");
      const target = wanted && found.find((c) => same(c.id, wanted) || same(c.name, wanted));
      if (channel && !target) throw invalid(`There is no channel "${channel}". See list_chat_channels.`);
      const { body, mentions, all } = encode(text, members.data);
      const id = crypto.randomUUID();
      const sentTo = must(
        await ctx.db.rpc("mcp_send_chat", {
          p_org: ctx.orgId,
          p_id: id,
          p_body: body,
          ...(target ? { p_channel: target.id } : { p_people: to! }),
          p_mentions: mentions,
          p_all: all,
        }),
      );
      return { sent: true, message_id: id, url: `${ctx.origin}/${me.workspace.slug}/chat/${sentTo}` };
    },
  );
}
