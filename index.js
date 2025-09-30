const { Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages
    ],
    partials: [Partials.Channel]
});

// Load environment variables from Render
const BOT_TOKEN = process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const STAFF_ROLE_IDS = process.env.STAFF_ROLE_IDS.split(','); // comma-separated IDs
const TICKET_CATEGORY_ID = process.env.TICKET_CATEGORY_ID;
const TICKET_LOG_CHANNEL_ID = process.env.TICKET_LOG_CHANNEL_ID;

client.once('ready', () => {
    console.log(`✅ Logged in as ${client.user.tag}`);
});

client.on('messageCreate', async message => {
    if (message.author.bot) return;

    // DM to open ticket
    if (message.channel.type === 1) { // DM
        const confirmRow = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('confirm_ticket')
                    .setLabel('Yes, open ticket')
                    .setStyle(ButtonStyle.Success)
            );

        const confirmEmbed = new EmbedBuilder()
            .setTitle('Ticket Confirmation')
            .setDescription('Do you want to open a ticket?')
            .setColor('Blue');

        const sent = await message.channel.send({ embeds: [confirmEmbed], components: [confirmRow] });
        return;
    }

    // Optional: Handle other commands like !modcall
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isButton()) return;

    // Confirm ticket button
    if (interaction.customId === 'confirm_ticket') {
        await interaction.deferUpdate();

        // Create ticket channel
        const guild = client.guilds.cache.get(GUILD_ID);
        if (!guild) return;

        const ticketChannel = await guild.channels.create({
            name: `ticket-${interaction.user.username}`.toLowerCase().replace(/\s/g, '-'),
            type: 0, // GUILD_TEXT
            parent: TICKET_CATEGORY_ID,
            permissionOverwrites: [
                {
                    id: guild.roles.everyone,
                    deny: ['ViewChannel']
                },
                ...STAFF_ROLE_IDS.map(id => ({ id, allow: ['ViewChannel', 'SendMessages'] })),
                { id: interaction.user.id, allow: ['ViewChannel', 'SendMessages'] }
            ]
        });

        // Send confirmation to user
        const embedUser = new EmbedBuilder()
            .setTitle('Ticket Created')
            .setDescription('Important: Temporary Support Delay\nThanks for opening a ticket. Please describe your issue clearly.')
            .setColor('Green');

        await interaction.user.send({ embeds: [embedUser] });

        // Send message in ticket channel
        const embedChannel = new EmbedBuilder()
            .setTitle('New Ticket')
            .setDescription(`Opened by <@${interaction.user.id}>`)
            .setColor('Green');

        const closeButton = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('close_ticket')
                    .setLabel('Close Ticket')
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId('claim_ticket')
                    .setLabel('Claim Ticket')
                    .setStyle(ButtonStyle.Primary)
            );

        await ticketChannel.send({ content: `<@&${STAFF_ROLE_IDS.join('> <@&')}>`, embeds: [embedChannel], components: [closeButton] });

        // Log ticket opened
        const logChannel = guild.channels.cache.get(TICKET_LOG_CHANNEL_ID);
        if (logChannel) {
            const logEmbed = new EmbedBuilder()
                .setTitle('Ticket Opened')
                .setDescription(`Ticket ${ticketChannel.name} opened by <@${interaction.user.id}>`)
                .setColor('Blue');
            logChannel.send({ embeds: [logEmbed] });
        }
    }

    // Claim ticket
    if (interaction.customId === 'claim_ticket') {
        const member = interaction.member;
        const ticketMsg = await interaction.channel.send({ content: `${member} claimed this ticket.` });
        await interaction.deferUpdate();
    }

    // Close ticket
    if (interaction.customId === 'close_ticket') {
        await interaction.deferUpdate();
        const filter = m => m.author.id === interaction.user.id;

        const embedAsk = new EmbedBuilder()
            .setTitle('Close Ticket')
            .setDescription('Are you sure you want to close this ticket? Type the reason or "handled" if issue was resolved.')
            .setColor('Red');

        await interaction.channel.send({ embeds: [embedAsk] });

        interaction.channel.awaitMessages({ filter, max: 1, time: 60000, errors: ['time'] })
            .then(async collected => {
                const reason = collected.first().content;
                const user = interaction.channel.members.find(m => !m.user.bot);

                if (user) {
                    let msgContent = reason.toLowerCase() === 'handled'
                        ? 'Your ticket has been closed. Thanks for contacting Los Angeles Airlines Support! Enjoy your day!'
                        : `Your ticket has been closed. Reason: ${reason}`;

                    user.send({ content: msgContent }).catch(() => { });
                }

                // Log closure
                const guild = interaction.guild;
                const logChannel = guild.channels.cache.get(TICKET_LOG_CHANNEL_ID);
                if (logChannel) {
                    const logEmbed = new EmbedBuilder()
                        .setTitle('Ticket Closed')
                        .setDescription(`Ticket ${interaction.channel.name} closed by ${interaction.user.tag}\nReason: ${reason}`)
                        .setColor('Red');
                    logChannel.send({ embeds: [logEmbed] });
                }

                // Delete ticket channel
                interaction.channel.delete();
            })
            .catch(() => interaction.channel.send('Ticket close timed out.'));
    }
});

client.login(BOT_TOKEN);
