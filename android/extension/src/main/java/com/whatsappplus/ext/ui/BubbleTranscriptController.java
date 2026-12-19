package com.whatsappplus.ext.ui;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.whatsappplus.ext.WhatsAppPlusRuntime;
import com.whatsappplus.ext.cache.TranscriptCacheDb;
import com.whatsappplus.ext.config.SettingsStore;
import com.whatsappplus.ext.watcher.VoiceNoteWatcher;

import java.io.File;
import java.lang.reflect.Field;
import java.util.List;

/**
 * Renders inline AI transcripts + optional summaries + manual "Transcribe" button
 * directly inside WhatsApp's voice-note chat bubbles.
 */
public final class BubbleTranscriptController {
    private static final String CARD_TAG = "whatsapp_plus_bubble_card";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    public static void attachToBubble(final View anchorView, final String durationHint) {
        if (anchorView == null) return;
        SettingsStore settings = WhatsAppPlusRuntime.getSettings();
        if (settings == null || !settings.isServiceEnabled()) return;

        MAIN.post(() -> {
            try {
                ViewGroup bubbleContainer = findBubbleLinearContainer(anchorView);
                if (bubbleContainer == null) return;

                final Context ctx = anchorView.getContext();
                LinearLayout card = (LinearLayout) bubbleContainer.findViewWithTag(CARD_TAG);
                if (card == null) {
                    card = buildTranscriptCard(ctx);
                    bubbleContainer.addView(card);
                }

                final File resolvedAudio = resolveAudioFileFromBubble(anchorView);
                updateCardState(card, resolvedAudio, durationHint);
            } catch (Throwable ignored) {
            }
        });
    }

    private static LinearLayout buildTranscriptCard(Context ctx) {
        boolean dark = isDarkTheme(ctx);
        LinearLayout card = new LinearLayout(ctx);
        card.setTag(CARD_TAG);
        card.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(ctx, 8);
        card.setPadding(pad, pad, pad, pad);

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(ctx, 10));
        bg.setColor(dark ? Color.parseColor("#1D2B33") : Color.parseColor("#F0F7F4"));
        card.setBackground(bg);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(ctx, 6);
        card.setLayoutParams(lp);

        TextView transcriptTv = new TextView(ctx);
        transcriptTv.setTag("wp_transcript_text");
        transcriptTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        transcriptTv.setTextColor(dark ? Color.parseColor("#E9EDEF") : Color.parseColor("#111B21"));
        transcriptTv.setVisibility(View.GONE);
        card.addView(transcriptTv);

        TextView summaryTv = new TextView(ctx);
        summaryTv.setTag("wp_summary_text");
        summaryTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        summaryTv.setTypeface(Typeface.DEFAULT, Typeface.ITALIC);
        summaryTv.setTextColor(dark ? Color.parseColor("#8696A0") : Color.parseColor("#54656F"));
        summaryTv.setPadding(0, dp(ctx, 4), 0, 0);
        summaryTv.setVisibility(View.GONE);
        card.addView(summaryTv);

        TextView btn = new TextView(ctx);
        btn.setTag("wp_transcribe_btn");
        btn.setText("Transcribe with AI");
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setTextColor(Color.parseColor("#25D366"));
        btn.setPadding(0, dp(ctx, 2), 0, dp(ctx, 2));
        card.addView(btn);

        return card;
    }

    private static void updateCardState(final LinearLayout card, final File audioFile, final String durationHint) {
        final TextView transcriptTv = card.findViewWithTag("wp_transcript_text");
        final TextView summaryTv = card.findViewWithTag("wp_summary_text");
        final TextView btn = card.findViewWithTag("wp_transcribe_btn");
        if (transcriptTv == null || summaryTv == null || btn == null) return;

        TranscriptCacheDb cache = WhatsAppPlusRuntime.getCache();
        TranscriptCacheDb.CacheEntry entry = (audioFile != null && cache != null)
                ? cache.get(VoiceNoteWatcher.cacheKeyFor(audioFile))
                : null;

        if (entry != null) {
            renderEntry(transcriptTv, summaryTv, btn, entry);
        } else {
            transcriptTv.setVisibility(View.GONE);
            summaryTv.setVisibility(View.GONE);
            btn.setText("Transcribe with AI");
            btn.setVisibility(View.VISIBLE);
        }

        btn.setOnClickListener(v -> {
            VoiceNoteWatcher watcher = WhatsAppPlusRuntime.getWatcher();
            if (watcher == null) return;
            File target = audioFile;
            if (target == null) {
                List<File> recent = watcher.listRecentVoiceNotes(1);
                if (!recent.isEmpty()) target = recent.get(0);
            }
            if (target == null) {
                Toast.makeText(card.getContext(), "Voice note audio file not downloaded yet", Toast.LENGTH_SHORT).show();
                return;
            }
            btn.setText("Transcribing...");
            final File finalTarget = target;
            watcher.transcribeFileAsync(finalTarget, false, (f, res) ->
                    MAIN.post(() -> renderEntry(transcriptTv, summaryTv, btn, res)));
        });
    }

    private static void renderEntry(TextView transcriptTv, TextView summaryTv, TextView btn, TranscriptCacheDb.CacheEntry entry) {
        transcriptTv.setText(entry.transcript);
        transcriptTv.setVisibility(View.VISIBLE);
        if (entry.summary != null && !entry.summary.isEmpty()) {
            summaryTv.setText("Summary: " + entry.summary);
            summaryTv.setVisibility(View.VISIBLE);
        } else {
            summaryTv.setVisibility(View.GONE);
        }
        btn.setText("Re-transcribe (" + entry.provider + ")");
        btn.setVisibility(View.VISIBLE);
    }

    private static ViewGroup findBubbleLinearContainer(View view) {
        ViewParent p = view.getParent();
        int depth = 0;
        while (p instanceof ViewGroup && depth < 6) {
            if (p instanceof LinearLayout && ((LinearLayout) p).getOrientation() == LinearLayout.VERTICAL) {
                return (ViewGroup) p;
            }
            p = p.getParent();
            depth++;
        }
        return (view instanceof ViewGroup) ? (ViewGroup) view : null;
    }

    /**
     * Walks up the enclosing ConversationRow and inspects object fields via reflection
     * to locate the bound voice note's local File (resilient across WhatsApp obfuscation).
     */
    private static File resolveAudioFileFromBubble(View view) {
        ViewParent p = view.getParent();
        int depth = 0;
        while (p != null && depth < 8) {
            File found = scanObjectForAudioFile(p, 0);
            if (found != null) return found;
            p = p.getParent();
            depth++;
        }
        return null;
    }

    private static File scanObjectForAudioFile(Object obj, int depth) {
        if (obj == null || depth > 2) return null;
        Class<?> cls = obj.getClass();
        String clsName = cls.getName();
        if (clsName.startsWith("android.") || clsName.startsWith("java.")) return null;

        for (Field f : cls.getDeclaredFields()) {
            try {
                f.setAccessible(true);
                Object val = f.get(obj);
                if (val instanceof File) {
                    File file = (File) val;
                    String name = file.getName().toLowerCase();
                    if (file.exists() && (name.endsWith(".opus") || name.endsWith(".ogg") || name.endsWith(".m4a"))) {
                        return file;
                    }
                } else if (val != null && depth < 2) {
                    String vCls = val.getClass().getName();
                    if (vCls.startsWith("X.") || vCls.startsWith("com.whatsapp.")) {
                        File nested = scanObjectForAudioFile(val, depth + 1);
                        if (nested != null) return nested;
                    }
                }
            } catch (Throwable ignored) {
            }
        }
        return null;
    }

    private static boolean isDarkTheme(Context ctx) {
        int mode = ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private static int dp(Context ctx, int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, ctx.getResources().getDisplayMetrics()));
    }

    private BubbleTranscriptController() {}
}
