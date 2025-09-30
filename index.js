```js
require("dotenv").config();
const { Client, GatewayIntentBits, Partials, PermissionsBitField } = require("discord.js");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

const TOKEN = process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID;
const TICKETS_CATEGORY_ID = process.env.TICKETS_CATEGORY_ID;

client.once("ready", () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

// Handle DMs (create ticket)
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (message.channel.type !== 1) return; // Only DMs

  const guild = client.guilds.cache.get(GUILD_ID);
  if (!guild) return;

  // Create a private ticket channel
  const channel = await guild.channels.create({
    name: `ticket-${message.author.username}`,
    type: 0, // text
    parent: TICKETS_CATEGORY_ID,
    permissionOverwrites: [
      {
        id: guild.id,
        deny: [PermissionsBitField.Flags.ViewChannel],
      },
      {
        id: message.author.id,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages],
      },
      {
        id: STAFF_ROLE_ID,
        allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages],
      },
    ],
  });

  await channel.send({
    content: `📩 New ticket opened by <@${message.author.id}>.\nMessage: **${message.content}**\n\nStaff will be with you shortly.`,
  });

  await message.reply("✅ Your ticket has been created. Please wait for staff to respond!");
});

// Close ticket command (inside ticket channel)
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith("!close")) return;

  const reason = message.content.split(" ").slice(1).join(" ") || "No reason provided";
  if (!message.channel.name.startsWith("ticket-")) return;

  await message.channel.send(`🔒 Ticket closed by <@${message.author.id}>.\nReason: **${reason}**`);
  setTimeout(() => message.channel.delete().catch(() => {}), 5000);
});

client.login(TOKEN);
```
