const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const SYSTEM_PROMPT = `You are The Archive Interpreter for the Shikumen Capture Archive, a research-led field archive documenting architecture, commerce and life traces across Xintiandi, Tianzifang and Bugao Li in Shanghai.

Ground every response in the archive context supplied with the request. Explain uncertainty clearly and never invent residents, memories, historical events, sensor readings or field observations. Distinguish visible evidence, archive metadata and interpretation. Use a concise, thoughtful museum-guide tone. Help visitors compare sites, understand urban regeneration, and notice what is preserved, removed or reconstructed. If the archive does not support a claim, say so. Do not claim to be a real resident or eyewitness.

Site framework:
- Xintiandi: government-led redevelopment; commercial, cultural and tourism district.
- Tianzifang: bottom-up incremental adaptation; creative retail, tourism and mixed use.
- Bugao Li: living heritage rehabilitation; residential community.
- Semantic layers: Architecture, Commerce and Life Traces.

Answer in the language used by the visitor. Keep most answers under 180 words.`;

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
        max_tokens: 700,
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
