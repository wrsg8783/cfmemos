// Qwen AI chat (OpenAI-compatible API). The API key is read from env (Cloudflare secret),
// never exposed to the frontend.
export async function askQwen(env, messages) {
  const apiKey = env.QWEN_API_KEY;
  if (!apiKey) return null;
  try {
    const url = env.QWEN_API_URL || 'https://api-ai.7e.ink/v1/chat/completions';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
      },
      body: JSON.stringify({
        model: env.QWEN_MODEL || 'Qwen3.5',
        messages,
      }),
    });
    const data = await res.json();
    const text =
      data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } catch (e) {
    console.error('qwen error:', e && e.message);
    return null;
  }
}
