module.exports = {
  name: 'hesabu',
  category: 'Zana',
  async execute({ args }) {
    const expr = args.join(' ').trim();
    if (!expr) return 'Mfano: !hesabu 10 + 5 * 2';
    if (!/^[0-9+\-*/().\s]+$/.test(expr)) {
      return 'Tumia namba na alama za hesabu (+, -, *, /) pekee.';
    }
    try {
      const value = Function(`"use strict"; return (${expr});`)();
      return `*${expr}* = *${value}*`;
    } catch {
      return 'Hesabu haijakamilika.';
    }
  }
};
