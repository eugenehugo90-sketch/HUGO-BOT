const quotes = [
  'Hatua ndogo za kila siku hujenga matokeo makubwa.',
  'Uthabiti hushinda kasi inayosimama njiani.',
  'Kila kitu kikubwa kilianza na jaribio la kwanza.'
];

module.exports = {
  name: 'nukuu',
  category: 'Burudani',
  async execute() {
    const pick = quotes[Math.floor(Math.random() * quotes.length)];
    return `_"${pick}"_`;
  }
};
