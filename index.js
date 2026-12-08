const fs = require('fs');
const path = require('path');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const PREFIX = '!';
const MAX_COMMANDS = 50;
const commands = new Map();

function loadCommands(dirPath) {
  if (!fs.existsSync(dirPath)) return;

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (commands.size >= MAX_COMMANDS) break;

    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      loadCommands(fullPath);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      const cmd = require(fullPath);
      const name = (cmd.name || path.basename(entry.name, '.js')).toLowerCase();
      if (!commands.has(name)) {
        commands.set(name, cmd);
      }
    }
  }
}

loadCommands(path.join(__dirname, 'commands'));

commands.set('menu', {
  name: 'menu',
  category: 'General',
  async execute() {
    const list = Array.from(commands.keys())
      .map((name, idx) => `${idx + 1}. ${PREFIX}${name}`)
      .join('\n');
    return `*ORODHA YA COMMAND (${commands.size}/${MAX_COMMANDS})*\n\n${list}`;
  }
});

function extractText(message) {
  const m = message.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  ).trim();
}

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' })
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      qrcode.generate(qr, { small: true });
      console.log('Scan QR code hii kwenye WhatsApp yako -> Linked Devices');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      console.log('Muunganisho umefungwa. Reconnect:', shouldReconnect);
      if (shouldReconnect) {
        startBot();
      }
    } else if (connection === 'open') {
      console.log(`Baileys Bot imeunganishwa! Command: ${commands.size}/${MAX_COMMANDS}`);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;

      const body = extractText(msg);
      if (!body.startsWith(PREFIX)) continue;

      const parts = body.slice(PREFIX.length).trim().split(/\s+/);
      const cmdName = (parts.shift() || '').toLowerCase();
      const command = commands.get(cmdName);

      if (command) {
        const reply = await command.execute({
          args: parts,
          msg,
          sock,
          jid: msg.key.remoteJid,
          commands
        });

        if (reply) {
          await sock.sendMessage(msg.key.remoteJid, { text: reply }, { quoted: msg });
        }
      }
    }
  });
}

startBot();
