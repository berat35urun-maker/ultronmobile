/** Qwen 3 ChatML biçimi. Resmî jinja şablonuyla birebir eşleştiği __tests__/chatml.test.ts ile doğrulanır. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Kullanıcı metni özel belirteç taşıyıp rol sınırını kıramasın. */
export function stripSpecial(text: string): string {
  return text.replace(/<\|[a-z_]*\|>/gi, '').replace(/<\/?(?:think|tool_call|tool_response)>/gi, '');
}

export function renderSystem(content: string): string {
  return `<|im_start|>system\n${content}<|im_end|>\n`;
}

export function renderMessages(messages: readonly ChatMessage[]): string {
  return messages.map((m) => `<|im_start|>${m.role}\n${stripSpecial(m.content)}<|im_end|>\n`).join('');
}

export function renderTurns(messages: readonly ChatMessage[]): string {
  // Düşünme modu kapalı: mobilde gecikme ve pil için.
  return `${renderMessages(messages)}<|im_start|>assistant\n<think>\n\n</think>\n\n`;
}

/** Model yine de düşünme bloğu üretirse kullanıcıya gösterme. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .replace(/<\|[a-z_]*\|>/gi, '')
    .trim();
}
