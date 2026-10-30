#!/usr/bin/env node
/**
 * scripts/send-push.js
 *
 * Utility script to send remote push notifications to CleverCash users
 * via the Expo Push Notification service (relayed through Google FCM v1).
 *
 * Usage:
 *   # Send to a specific token:
 *   node scripts/send-push.js --token "ExponentPushToken[xxxxxxxxxxxxxx]" --title "CleverCash Update" --body "Check out the latest features in v1.1.5!"
 *
 *   # Send an announcement with custom data / link:
 *   node scripts/send-push.js --token "ExponentPushToken[...]" --title "Special Notice" --body "Tap to view update" --url "https://clevercash.online/download"
 *
 *   # Send and deep-link to a screen:
 *   node scripts/send-push.js --token "ExponentPushToken[...]" --title "New Group Split" --body "You were added to a dinner expense" --screen "Groups"
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

// Helper to parse CLI args like --key="value" or --key value
function parseArgs() {
    const args = process.argv.slice(2);
    const parsed = {};
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg.startsWith('--')) {
            const eqIndex = arg.indexOf('=');
            if (eqIndex !== -1) {
                const key = arg.slice(2, eqIndex);
                const val = arg.slice(eqIndex + 1);
                parsed[key] = val;
            } else {
                const key = arg.slice(2);
                const next = args[i + 1];
                if (next && !next.startsWith('--')) {
                    parsed[key] = next;
                    i++;
                } else {
                    parsed[key] = true;
                }
            }
        }
    }
    return parsed;
}

async function sendPushNotification(message) {
    console.log('\n🚀 Dispatching Push Notification...');
    console.log('Payload:', JSON.stringify(message, null, 2));

    try {
        const response = await fetch(EXPO_PUSH_URL, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Accept-Encoding': 'gzip, deflate',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(message),
        });

        const data = await response.json();
        console.log('\n📥 Response from Expo Push Service:');
        console.log(JSON.stringify(data, null, 2));

        if (data.data) {
            const results = Array.isArray(data.data) ? data.data : [data.data];
            let successCount = 0;
            let errorCount = 0;

            results.forEach((res, idx) => {
                if (res.status === 'ok') {
                    successCount++;
                    console.log(`  [${idx + 1}] Ticket ID: ${res.id} ✅ (Success)`);
                } else {
                    errorCount++;
                    console.error(`  [${idx + 1}] Error: ${res.message || res.details?.error} ❌`);
                }
            });

            console.log(`\nSummary: ${successCount} sent, ${errorCount} failed.`);
        }
    } catch (error) {
        console.error('\n❌ Network or transmission error:', error);
    }
}

async function main() {
    const args = parseArgs();

    if (!args.token) {
        console.log(`
CleverCash Push Notification Dispatcher (FCM v1 / EAS)
======================================================

Required arguments:
  --token    Recipient Expo Push Token (e.g. ExponentPushToken[xxxxxxx])
             You can copy this directly from the app:
             Settings -> Notifications -> Remote Push Notifications -> Copy Token

Optional arguments:
  --title    Notification title (default: "CleverCash Notice")
  --body     Notification message body (default: "Hello from CleverCash!")
  --channel  Android channel: "announcements" (high), "group-activity", "default"
  --screen   App screen to navigate on tap (e.g. "Dashboard", "Groups", "Settings")
  --url      Web URL to open on tap (e.g. "https://clevercash.online")
  --type     Custom event type (e.g. "ANNOUNCEMENT")

Example:
  node scripts/send-push.js --token="ExponentPushToken[ABC123xyz]" --title="Welcome" --body="Notification test succeeded!"
        `);
        process.exit(0);
    }

    const payload = {
        to: args.token,
        sound: 'default',
        title: args.title || 'CleverCash Notice 🔔',
        body: args.body || 'This is a push notification sent from the backend!',
        channelId: args.channel || 'announcements',
        data: {
            url: args.url || null,
            screen: args.screen || null,
            type: args.type || 'ANNOUNCEMENT',
            sentAt: new Date().toISOString(),
        },
    };

    await sendPushNotification(payload);
}

main();
