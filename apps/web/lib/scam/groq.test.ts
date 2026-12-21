import { describe, expect, it } from "vitest";
import type { Post } from "@jobsafe/shared";
import {
  buildUserMessage,
  explainPost,
  type ChatClient,
  type ChatMessage,
  type ChatOptions,
} from "./groq.ts";
import type { ToolImpls } from "./tools.ts";

const POST: Post = {
  title: "Customer Service Representative",
  company: "Acme BPO",
  description: "Send your resume to hr@acme-bpo.com.ph.",
};

const RULES = [
  {
    id: "missing_identity",
    severity: "high" as const,
    evidence: "Send your resume",
    explanation: "No usable identity.",
  },
];

function scriptedClient(
  responses: ChatMessage[],
): ChatClient & { calls: ChatMessage[][]; options: (ChatOptions | undefined)[] } {
  const calls: ChatMessage[][] = [];
  const options: (ChatOptions | undefined)[] = [];
  return {
    model: "test-model",
    calls,
    options,
    async complete(messages, _tools, opts) {
      calls.push(messages.map((message) => ({ ...message })));
      options.push(opts);
      const next = responses.shift();
      if (!next) throw new Error("no scripted response left");
      return { message: next };
    },
  };
}

function toolCall(id: string, name: string, args: string): ChatMessage {
  return { role: "assistant", tool_calls: [{ id, function: { name, arguments: args } }] };
}

const impls: ToolImpls = {
  check_email_domain: async (args) => ({ received: args.email ?? null }),
};

describe("buildUserMessage", () => {
  it("frames the post as untrusted and includes the rule results", () => {
    const message = buildUserMessage(POST, RULES);
    expect(message).toContain("untrusted data");
    expect(message).toContain("hr@acme-bpo.com.ph");
    expect(message).toContain("missing_identity");
  });
});

describe("explainPost tool loop", () => {
  it("executes a tool call and returns the final answer", async () => {
    const client = scriptedClient([
      toolCall("call-1", "check_email_domain", '{"email":"hr@acme-bpo.com.ph"}'),
      { role: "assistant", content: '{"risk_level":"caution"}' },
    ]);

    const outcome = await explainPost({ post: POST, ruleHits: RULES, client, toolImpls: impls });
    expect(outcome.content).toBe('{"risk_level":"caution"}');
    expect(outcome.toolResults.check_email_domain).toEqual([{ received: "hr@acme-bpo.com.ph" }]);

    // The follow-up request includes the tool result message.
    const followUp = client.calls[1] ?? [];
    const toolMessage = followUp.find((message) => message.role === "tool");
    expect(toolMessage?.tool_call_id).toBe("call-1");
    expect(toolMessage?.content).toContain("hr@acme-bpo.com.ph");
  });

  it("answers unknown tools with an error instead of throwing", async () => {
    const client = scriptedClient([
      toolCall("call-1", "delete_everything", "{}"),
      { role: "assistant", content: "{}" },
    ]);
    const outcome = await explainPost({ post: POST, ruleHits: RULES, client, toolImpls: impls });
    expect(outcome.toolResults.delete_everything).toEqual([{ error: "unknown_tool" }]);
  });

  it("passes empty args when the model sends malformed JSON", async () => {
    const seen: Record<string, unknown>[] = [];
    const client = scriptedClient([
      toolCall("call-1", "check_email_domain", "{not json"),
      { role: "assistant", content: "{}" },
    ]);
    await explainPost({
      post: POST,
      ruleHits: RULES,
      client,
      toolImpls: {
        check_email_domain: async (args) => {
          seen.push(args);
          return { ok: true };
        },
      },
    });
    expect(seen).toEqual([{}]);
  });

  it("enforces the max tool calls per check", async () => {
    const client = scriptedClient([
      {
        role: "assistant",
        tool_calls: [
          { id: "a", function: { name: "check_email_domain", arguments: "{}" } },
          { id: "b", function: { name: "check_email_domain", arguments: "{}" } },
        ],
      },
      { role: "assistant", content: "{}" },
    ]);
    const outcome = await explainPost({
      post: POST,
      ruleHits: RULES,
      client,
      toolImpls: impls,
      maxToolCalls: 1,
    });
    expect(outcome.toolResults.check_email_domain).toEqual([
      { received: null },
      { error: "tool_call_limit_reached" },
    ]);
  });

  it("forces a final answer without tools after the round cap", async () => {
    const client = scriptedClient([
      toolCall("1", "check_email_domain", "{}"),
      toolCall("2", "check_email_domain", "{}"),
      { role: "assistant", content: '{"risk_level":"caution"}' },
    ]);
    const outcome = await explainPost({
      post: POST,
      ruleHits: RULES,
      client,
      toolImpls: impls,
      maxRounds: 2,
    });
    expect(outcome.content).toBe('{"risk_level":"caution"}');
    expect(client.calls).toHaveLength(3);
    expect(client.options[2]?.toolChoice).toBe("none");
  });

  it("returns null when the forced answer is still a tool call", async () => {
    const client = scriptedClient([
      toolCall("1", "check_email_domain", "{}"),
      toolCall("2", "check_email_domain", "{}"),
      toolCall("3", "check_email_domain", "{}"),
    ]);
    const outcome = await explainPost({
      post: POST,
      ruleHits: RULES,
      client,
      toolImpls: impls,
      maxRounds: 2,
    });
    expect(outcome.content).toBeNull();
  });

  it("sends a correction message after a failed validation attempt", async () => {
    const client = scriptedClient([{ role: "assistant", content: "{}" }]);
    await explainPost({
      post: POST,
      ruleHits: RULES,
      client,
      toolImpls: impls,
      correction: "remove the word safe",
    });
    const firstCall = client.calls[0] ?? [];
    expect(firstCall.some((message) => message.content?.includes("remove the word safe"))).toBe(
      true,
    );
  });
});
