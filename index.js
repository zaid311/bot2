require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Channel],
});

client.ticketMap = new Map(); // Map<channelId, userId>

client.once("ready", () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

// ----- DM listener for ticket creation -----
client.on("messageCreate", async (message) => {
  if (message.author.bot || message.channel.type !== ChannelType.DM) return;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("confirm_ticket").setLabel("Yes").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("cancel_ticket").setLabel("No").setStyle(ButtonStyle.Danger)
  );

  const embed = new EmbedBuilder()
    .setTitle("Open a Ticket?")
    .setDescription("Do you want to open a support ticket with our team?")
    .setColor("Blue")
    .setTimestamp();

  await message.channel.send({ embeds: [embed], components: [row] });
});

// ----- Interaction handler -----
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton() && !interaction.isModalSubmit()) return;
  const user = interaction.user;

  // Cancel ticket
  if (interaction.isButton() && interaction.customId === "cancel_ticket") {
    await interaction.update({ content: "❌ Ticket creation cancelled.", embeds: [], components: [] });
    return;
  }

  // Confirm ticket
  if (interaction.isButton() && interaction.customId === "confirm_ticket") {
    await interaction.update({ content: "✅ Ticket creation in progress...", embeds: [], components: [] });

    try {
      const guild = await client.guilds.fetch(process.env.GUILD_ID);
      const category = await guild.channels.fetch(process.env.TICKET_CATEGORY_ID);

      const ticketChannel = await guild.channels.create({
        name: `ticket-${user.username}`,
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
          { id: guild.roles.everyone, deny: ['ViewChannel'] },
          { id: user.id, allow: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] },
        ],
      });

      client.ticketMap.set(ticketChannel.id, user.id);

      // Staff roles
      const staffRoles = process.env.STAFF_ROLE_IDS ? process.env.STAFF_ROLE_IDS.split(",") : [];
      for (const roleId of staffRoles) {
        await ticketChannel.permissionOverwrites.edit(roleId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      }

      // Ticket channel message
      const embed = new EmbedBuilder()
        .setTitle("New Ticket")
        .setDescription(`Ticket from **${user.tag}**`)
        .setColor("Blue")
        .setTimestamp();

      const buttons = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`claim_${ticketChannel.id}`).setLabel("Claim").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`close_${ticketChannel.id}`).setLabel("Close").setStyle(ButtonStyle.Danger)
      );

      await ticketChannel.send({
        content: staffRoles.length > 0 ? staffRoles.map(id => `<@&${id}>`).join(" ") : "",
        embeds: [embed],
        components: [buttons],
      });

      // User DM
      const confirmationEmbed = new EmbedBuilder()
        .setTitle("Ticket Creation Confirmation")
        .setDescription(
          "Important: Temporary Support Delay\n\n" +
          "Thanks for opening a ticket. Our team may take longer than usual to respond.\n" +
          "Please describe clearly why you opened your ticket."
        )
        .setColor("Green")
        .setTimestamp();
      await user.send({ embeds: [confirmationEmbed] });

      // Ticket log
      const logChannel = await guild.channels.fetch(process.env.TICKET_LOG_CHANNEL_ID);
      await logChannel.send({
        embeds: [
          new EmbedBuilder()
            .setTitle("🎫 Ticket Opened")
            .setDescription(`**User:** ${user.tag} (${user.id})\n**Channel:** <#${ticketChannel.id}>`)
            .setColor("Green")
            .setTimestamp()
        ]
      });

    } catch (err) {
      console.error("❌ Error creating ticket:", err);
      await user.send("⚠️ Something went wrong while creating your ticket.");
    }
    return;
  }

  // Claim / Close buttons
  if (interaction.isButton() && (interaction.customId.startsWith("claim") || interaction.customId.startsWith("close"))) {
    const [action, channelId] = interaction.customId.split("_");
    const ticketUserId = client.ticketMap.get(channelId);
    if (!ticketUserId) return;
    const ticketChannel = await client.channels.fetch(channelId);

    if (action === "claim") {
      if (ticketChannel.claimedBy) {
        await interaction.reply({ content: `❌ Ticket already claimed by <@${ticketChannel.claimedBy}>`, ephemeral: true });
        return;
      }
      ticketChannel.claimedBy = interaction.user.id;
      await interaction.update({ content: `✅ Ticket claimed by <@${interaction.user.id}>`, components: interaction.message.components });

      // Log claimed
      const logChannel = await ticketChannel.guild.channels.fetch(process.env.TICKET_LOG_CHANNEL_ID);
      await logChannel.send({
        embeds: [
          new EmbedBuilder()
            .setTitle("✅ Ticket Claimed")
            .setDescription(`**Channel:** <#${ticketChannel.id}>\n**Claimed By:** ${interaction.user.tag}`)
            .setColor("Blue")
            .setTimestamp()
        ]
      });
      return;
    }

    if (action === "close") {
      const modal = new ModalBuilder()
        .setCustomId(`close_modal_${channelId}`)
        .setTitle("Close Ticket");

      const reasonInput = new TextInputBuilder()
        .setCustomId("close_reason")
        .setLabel("Reason for closing ticket")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      const handledInput = new TextInputBuilder()
        .setCustomId("close_handled")
        .setLabel("Was the ticket handled? (Yes/No)")
        .setStyle(TextInputStyle.Short)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(reasonInput),
        new ActionRowBuilder().addComponents(handledInput)
      );

      await interaction.showModal(modal);
      return;
    }
  }

  // Modal submit
  if (interaction.isModalSubmit() && interaction.customId.startsWith("close_modal_")) {
    const channelId = interaction.customId.split("_")[2];
    const ticketUserId = client.ticketMap.get(channelId);

    if (!channelId || !ticketUserId) {
      return interaction.reply({ content: "❌ Could not find ticket info.", ephemeral: true });
    }

    try {
      const ticketChannel = await client.channels.fetch(channelId);
      const reason = interaction.fields.getTextInputValue("close_reason");
      const handled = interaction.fields.getTextInputValue("close_handled").toLowerCase() === "yes";

      const ticketUser = await client.users.fetch(ticketUserId);

      let dmMessage;
      if (handled) {
        dmMessage = "✅ Your ticket has been closed. Thanks for contacting Los Angeles Airlines Support! Enjoy your day!";
      } else {
        dmMessage = `⚠️ Your ticket has been closed. Reason: ${reason}`;
      }

      const dmEmbed = new EmbedBuilder()
        .setTitle("Ticket Closed")
        .setDescription(dmMessage)
        .setColor("Red")
        .setTimestamp();

      try { await ticketUser.send({ embeds: [dmEmbed] }); } catch {}

      // Log closure
      const logChannel = await ticketChannel.guild.channels.fetch(process.env.TICKET_LOG_CHANNEL_ID);
      await logChannel.send({
        embeds: [
          new EmbedBuilder()
            .setTitle("🗑️ Ticket Closed")
            .setDescription(`**Channel:** <#${ticketChannel.id}>\n**Closed By:** ${interaction.user.tag}\n**Handled:** ${handled ? "Yes" : "No"}\n**Reason:** ${reason}`)
            .setColor("Red")
            .setTimestamp()
        ]
      });

      client.ticketMap.delete(channelId);
      await ticketChannel.delete("Ticket closed");

      await interaction.reply({ content: "✅ Ticket closed successfully.", ephemeral: true });
    } catch (err) {
      console.error("❌ Error closing ticket:", err);
      await interaction.reply({ content: "❌ Something went wrong while closing the ticket.", ephemeral: true });
    }
  }
});

// ----- Forward messages -----
// Staff → User
client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  if (message.channel.type === ChannelType.GuildText && client.ticketMap.has(message.channel.id) && message.author.id !== client.user.id) {
    const userId = client
const express = require("express");
const app = express();
const PORT = process.env.PORT || 3000;

// Simple endpoint to respond to pings
app.get("/", (req, res) => {
  res.send("Bot is alive!");
});

app.listen(PORT, () => console.log(`🌐 Keep-alive server running on port ${PORT}`));
