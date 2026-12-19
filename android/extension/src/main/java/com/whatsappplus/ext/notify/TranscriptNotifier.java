package com.whatsappplus.ext.notify;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Posts rich expandable Android notifications when incoming voice notes finish transcribing.
 */
public final class TranscriptNotifier {
    private static final String TAG = "WhatsAppPlus";
    private static final String CHANNEL_ID = "whatsapp_plus_transcripts";
    private static final String CHANNEL_NAME = "WhatsApp Plus Transcripts";
    private static final AtomicInteger NEXT_ID = new AtomicInteger(42000);

    private final Context context;

    public TranscriptNotifier(Context context) {
        this.context = context.getApplicationContext();
        ensureChannel();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;
                NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
                if (existing == null) {
                    NotificationChannel channel = new NotificationChannel(
                            CHANNEL_ID,
                            CHANNEL_NAME,
                            NotificationManager.IMPORTANCE_HIGH
                    );
                    channel.setDescription("AI voice note transcriptions from WhatsApp Plus");
                    nm.createNotificationChannel(channel);
                }
            } catch (Throwable t) {
                Log.w(TAG, "Failed to create notification channel", t);
            }
        }
    }

    public void postTranscript(String title, String transcript, String summary) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            String body = transcript;
            if (summary != null && !summary.isEmpty()) {
                body = "Summary: " + summary + "\n\n" + transcript;
            }

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(context, CHANNEL_ID)
                    : new Notification.Builder(context);

            Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            PendingIntent pi = null;
            if (launch != null) {
                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }
                pi = PendingIntent.getActivity(context, 0, launch, flags);
            }

            builder.setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .setContentTitle(title != null && !title.isEmpty() ? title : "Voice Note Transcript")
                    .setContentText(transcript)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setAutoCancel(true);

            if (pi != null) {
                builder.setContentIntent(pi);
            }

            nm.notify(NEXT_ID.incrementAndGet(), builder.build());
        } catch (Throwable t) {
            Log.w(TAG, "Failed to post transcript notification", t);
        }
    }
}
