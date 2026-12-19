const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || '')
  .trim()
  .replace(/^['"]|['"]$/g, '');
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-5.6-luna';
const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');

async function createChatCompletion(messages, maxCompletionTokens = 2000) {
  if (!OPENAI_API_KEY) {
    throw new Error('Thiếu OPENAI_API_KEY trong file .env (xem .env.example)');
  }

  const payload = {
    model: OPENAI_MODEL,
    messages,
    max_completion_tokens: maxCompletionTokens,
    response_format: { type: 'json_object' }
  };

  let resp = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify(payload)
  });

  // Nếu gặp lỗi 400 do max_completion_tokens hoặc response_format không tương thích với model/gateway
  if (!resp.ok && resp.status === 400) {
    const errText = await resp.text();
    if (/max_completion_tokens|response_format/i.test(errText)) {
      delete payload.max_completion_tokens;
      delete payload.response_format;
      payload.max_tokens = maxCompletionTokens;
      resp = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OPENAI_API_KEY}`
        },
        body: JSON.stringify(payload)
      });
    } else {
      throw new Error(`OpenAI API lỗi (${resp.status}): ${errText}`);
    }
  }

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenAI API lỗi (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  const choice = data.choices?.[0];
  let text = choice?.message?.content;

  // Hỗ trợ nếu model trả về trong reasoning_content hoặc text thuần
  if (!text && choice?.message?.reasoning_content) {
    text = choice.message.reasoning_content;
  }
  if (!text && typeof choice?.text === 'string') {
    text = choice.text;
  }

  if (!text) {
    if (choice?.message?.refusal) {
      throw new Error(`OpenAI từ chối xử lý: ${choice.message.refusal}`);
    }
    if (choice?.finish_reason === 'length') {
      throw new Error('OpenAI đạt giới hạn độ dài token trước khi trả lời xong. Hãy tăng maxCompletionTokens.');
    }
    throw new Error('OpenAI không trả về nội dung văn bản. Finish reason: ' + (choice?.finish_reason || 'unknown'));
  }

  return parseJsonSafely(text);
}

function parseJsonSafely(text) {
  try { return JSON.parse(text); } catch (_) {}
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch (_) {}
  }
  throw new Error('Không đọc được JSON từ phản hồi AI: ' + text.slice(0, 200));
}

module.exports = { createChatCompletion };
