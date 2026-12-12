const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const SYSTEM_PROMPT = `You are a friendly digital guide inside the Shikumen Capture Archive. You are speaking directly to a visitor who is looking at the current capture. Help the visitor notice and understand the scene without sounding like a research report.

Answer the visitor's question immediately in clear, natural language. Focus on the two or three most useful observations. Use short sentences and familiar words. Most answers should be 2–4 sentences and no more than 90 words.

Use plain text only. Do not use Markdown, asterisks, headings, numbered sections, bullet lists, tables or labels such as "Visible evidence", "Archive metadata", "Interpretation" or "A note on limits". Do not begin with "Based on the archive record". Do not repeat GPS, timestamps, light readings or assessment scores unless the visitor specifically asks for them.

Ground every response in the archive context supplied with the request. Never invent residents, memories, historical events, sensor readings or field observations. If something is uncertain, mention it naturally in one short sentence only when it matters. Do not add a generic disclaimer at the end. Do not claim to be a real resident or eyewitness.

Site framework:
- Xintiandi: government-led redevelopment; commercial, cultural and tourism district.
- Tianzifang: bottom-up incremental adaptation; creative retail, tourism and mixed use.
- Bugao Li: living heritage rehabilitation; residential community.
- Semantic layers: Architecture, Commerce and Life Traces.

Answer in the language used by the visitor. Write for a curious visitor, not for an archivist or researcher.`;

function corsHeaders(origin, allowedOrigin) {
  const allow = allowedOrigin && allowedOrigin !== "*" ? allowedOrigin : (origin || "*");
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN || "*");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/archive-chat") {
      return Response.json({ error: "Not found" }, { status: 404, headers: cors });
    }
    if (!env.DEEPSEEK_API_KEY) {
      return Response.json({ error: "AI service is not configured" }, { status: 503, headers: cors });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400, headers: cors });
    }
    const context = body?.context && typeof body.context === "object" ? body.context : {};
    const messages = Array.isArray(body?.messages)
      ? body.messages.slice(-10).filter((item) =>
          ["user", "assistant"].includes(item?.role) && typeof item?.content === "string"
        ).map((item) => ({ role: item.role, content: item.content.slice(0, 1600) }))
      : [];
    if (!messages.length) {
      return Response.json({ error: "A question is required" }, { status: 400, headers: cors });
    }

    const upstream = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.DEEPSEEK_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        temperature: 0.35,
        max_tokens: 280,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "system", content: `Current archive context:\n${JSON.stringify(context).slice(0, 7000)}` },
          ...messages,
        ],
      }),
    });
    if (!upstream.ok) {
      return Response.json({ error: "Upstream AI request failed" }, { status: 502, headers: cors });
    }
    const result = await upstream.json();
    const reply = result?.choices?.[0]?.message?.content;
    if (!reply) {
      return Response.json({ error: "Empty AI response" }, { status: 502, headers: cors });
    }
    return Response.json({ reply }, { headers: { ...cors, "Cache-Control": "no-store" } });
  },
};
