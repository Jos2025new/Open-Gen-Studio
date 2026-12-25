/** Pure JSONL / ACP event text extractors for server/host-accounts.js. */

export function textFromCodexContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((p) => (typeof p === 'string' ? p : p && typeof p === 'object' && typeof p.text === 'string' ? p.text : ''))
    .join('');
}

export function extractCodexText(event, streamedByItem) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'error' || event.error) return '';

  const deltaVal = typeof event.delta === 'string'
    ? event.delta
    : event.delta && typeof event.delta === 'object'
      ? (typeof event.delta.text === 'string' ? event.delta.text : typeof event.delta.content === 'string' ? event.delta.content : '')
      : '';
  if (deltaVal) {
    const itemKey = typeof event.item_id === 'string' ? event.item_id : '__default__';
    streamedByItem.set(itemKey, (streamedByItem.get(itemKey) ?? '') + deltaVal);
    return deltaVal;
  }

  if (event.type === 'item.completed' && event.item && typeof event.item === 'object') {
    const item = event.item;
    const itemType = item.type;
    if (itemType && itemType !== 'agent_message' && itemType !== 'message') return '';
    const full = typeof item.text === 'string' ? item.text : textFromCodexContent(item.content);
    if (!full) return '';
    const itemKey = typeof item.id === 'string' ? item.id : '__default__';
    const prior = streamedByItem.get(itemKey) ?? '';
    if (prior && full.startsWith(prior)) return full.slice(prior.length);
    return prior === full ? '' : full;
  }

  if (event.type === 'agent_message' || event.type === 'message' || event.role === 'assistant') {
    return typeof event.text === 'string' ? event.text : textFromCodexContent(event.content);
  }
  return '';
}

export function extractClaudeText(event, state) {
  if (!event || typeof event !== 'object') return '';
  const inner = event.type === 'stream_event' && event.event && typeof event.event === 'object' ? event.event : event;

  if (inner.type === 'message_start') {
    state.deltaText = '';
    return '';
  }
  if (inner.type === 'content_block_delta') {
    const text = typeof inner.delta === 'string'
      ? inner.delta
      : inner.delta && typeof inner.delta === 'object' && typeof inner.delta.text === 'string'
        ? inner.delta.text
        : '';
    if (text) {
      state.deltaText += text;
      state.emittedAny = true;
    }
    return text;
  }
  if (event.type === 'assistant') {
    const rawContent = event.message?.content ?? event.content;
    const text = typeof event.text === 'string' ? event.text : textFromCodexContent(rawContent);
    if (!text) return '';
    if (state.deltaText && text.startsWith(state.deltaText)) {
      const rest = text.slice(state.deltaText.length);
      state.deltaText = '';
      if (rest) state.emittedAny = true;
      return rest;
    }
    state.deltaText = '';
    state.emittedAny = true;
    return text;
  }
  if (event.type === 'result' && !event.is_error && typeof event.result === 'string') {
    if (state.emittedAny) return '';
    state.emittedAny = true;
    return event.result;
  }
  return '';
}

export function extractAcpUpdateText(params) {
  if (!params || typeof params !== 'object') return '';
  const upd = params.update && typeof params.update === 'object' ? params.update : null;
  if (upd) {
    const kind = upd.sessionUpdate;
    if (kind && kind !== 'agent_message_chunk' && kind !== 'message') return '';
    if (typeof upd.text === 'string') return upd.text;
    if (typeof upd.delta === 'string') return upd.delta;
    if (typeof upd.content === 'string') return upd.content;
    if (upd.content && typeof upd.content === 'object' && typeof upd.content.text === 'string') return upd.content.text;
  }
  if (typeof params.text === 'string') return params.text;
  if (typeof params.delta === 'string') return params.delta;
  if (params.content && typeof params.content === 'object' && typeof params.content.text === 'string') return params.content.text;
  if (Array.isArray(params.content)) return textFromCodexContent(params.content);
  return '';
}
