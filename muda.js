module.exports = {
  name: 'muda',
  category: 'General',
  async execute() {
    return `Tarehe na muda: ${new Date().toLocaleString('sw-TZ')}`;
  }
};
