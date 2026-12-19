package com.whatsappplus.ext.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import com.whatsappplus.ext.WhatsAppPlusRuntime;
import com.whatsappplus.ext.ai.AiHttpClient;
import com.whatsappplus.ext.cache.TranscriptCacheDb;
import com.whatsappplus.ext.config.AiProviders;
import com.whatsappplus.ext.config.SettingsStore;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;

/**
 * Programmatic native Android Settings UI injected into WhatsApp's SettingsFragment
 * and SettingsTranscription screens (zero XML resource ID dependencies).
 */
public final class SettingsDialog {
    private static final String ENTRY_TAG = "whatsapp_plus_settings_entry";

    public static void injectSettingsBanner(final Activity activity) {
        if (activity == null) return;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try {
                View root = activity.findViewById(android.R.id.content);
                if (root != null) {
                    injectIntoViewHierarchy(activity, root);
                }
            } catch (Throwable ignored) {
            }
        }, 250);
    }

    public static void injectIntoViewHierarchy(final Context ctx, final View root) {
        if (ctx == null || root == null) return;
        if (root.findViewWithTag(ENTRY_TAG) != null) return;

        ViewGroup targetContainer = findBestLinearContainer(root);
        if (targetContainer == null) return;

        boolean dark = isDarkTheme(ctx);
        LinearLayout card = new LinearLayout(ctx);
        card.setTag(ENTRY_TAG);
        card.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(ctx, 14);
        card.setPadding(pad, pad, pad, pad);

        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(ctx, 14));
        bg.setColor(dark ? Color.parseColor("#132D25") : Color.parseColor("#E7F8F0"));
        bg.setStroke(dp(ctx, 1), Color.parseColor("#25D366"));
        card.setBackground(bg);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        int m = dp(ctx, 12);
        lp.setMargins(m, m, m, m);
        card.setLayoutParams(lp);

        TextView title = new TextView(ctx);
        title.setText("WhatsApp Plus AI");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(dark ? Color.parseColor("#E9EDEF") : Color.parseColor("#111B21"));
        card.addView(title);

        SettingsStore store = WhatsAppPlusRuntime.getSettings();
        String providerLabel = store != null ? AiProviders.get(store.getProvider()).label : "Google Gemini";
        String modelLabel = store != null ? store.getModel() : "";
        TextView subtitle = new TextView(ctx);
        subtitle.setText("Embedded Voice Note Transcription • " + providerLabel + (modelLabel.isEmpty() ? "" : " (" + modelLabel + ")"));
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        subtitle.setTextColor(dark ? Color.parseColor("#8696A0") : Color.parseColor("#54656F"));
        subtitle.setPadding(0, dp(ctx, 3), 0, 0);
        card.addView(subtitle);

        card.setOnClickListener(v -> show(ctx));

        try {
            targetContainer.addView(card, 0);
        } catch (Throwable ignored) {
            try {
                targetContainer.addView(card);
            } catch (Throwable ignored2) {
            }
        }
    }

    public static void show(final Context ctx) {
        final SettingsStore settings = WhatsAppPlusRuntime.getSettings();
        if (settings == null) return;

        boolean dark = isDarkTheme(ctx);
        int textColor = dark ? Color.parseColor("#E9EDEF") : Color.parseColor("#111B21");
        int subColor = dark ? Color.parseColor("#8696A0") : Color.parseColor("#54656F");

        ScrollView scroll = new ScrollView(ctx);
        LinearLayout container = new LinearLayout(ctx);
        container.setOrientation(LinearLayout.VERTICAL);
        int p = dp(ctx, 18);
        container.setPadding(p, p, p, p);
        scroll.addView(container);

        final Switch swEnabled = addSwitch(ctx, container, "Enable WhatsApp Plus AI", settings.isServiceEnabled(), textColor);
        final Switch swAuto = addSwitch(ctx, container, "Auto-transcribe incoming voice notes", settings.isAutoTranscribe(), textColor);
        final Switch swSummarize = addSwitch(ctx, container, "Summarize voice notes", settings.isSummarize(), textColor);
        final Switch swNotify = addSwitch(ctx, container, "Post transcript notifications", settings.isNotifyTranscript(), textColor);
        final Switch swSuppress = addSwitch(ctx, container, "Suppress default voice notifications", settings.isSuppressVoiceNotif(), textColor);

        addSectionHeader(ctx, container, "Transcription Provider");
        final List<AiProviders.ProviderDef> allProviders = AiProviders.all();
        final List<String> providerLabels = new ArrayList<>();
        int selectedProvIdx = 0;
        for (int i = 0; i < allProviders.size(); i++) {
            providerLabels.add(allProviders.get(i).label);
            if (allProviders.get(i).id.equals(settings.getProvider())) {
                selectedProvIdx = i;
            }
        }
        final Spinner spProvider = addSpinner(ctx, container, providerLabels, selectedProvIdx);

        addLabel(ctx, container, "Transcription Model", subColor);
        final Spinner spModel = new Spinner(ctx);
        container.addView(spModel);

        addLabel(ctx, container, "API Key (for selected provider)", subColor);
        final EditText etApiKey = addEditText(ctx, container, "Paste API key...", settings.getApiKey(settings.getProvider()), true);

        final List<String> currentModelIds = new ArrayList<>();
        Runnable refreshModels = () -> {
            AiProviders.ProviderDef def = allProviders.get(spProvider.getSelectedItemPosition());
            currentModelIds.clear();
            List<String> labels = new ArrayList<>();
            int sel = 0;
            String curModel = settings.getModel();
            for (int i = 0; i < def.audioModels.size(); i++) {
                AiProviders.ModelOption opt = def.audioModels.get(i);
                currentModelIds.add(opt.id);
                labels.add(opt.label);
                if (opt.id.equals(curModel)) sel = i;
            }
            ArrayAdapter<String> adapter = new ArrayAdapter<>(ctx, android.R.layout.simple_spinner_dropdown_item, labels);
            spModel.setAdapter(adapter);
            spModel.setSelection(sel);
            etApiKey.setText(settings.getApiKey(def.id));
        };
        refreshModels.run();

        spProvider.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int pos, long id) {
                refreshModels.run();
            }
            @Override
            public void onNothingSelected(AdapterView<?> parent) {}
        });

        addSectionHeader(ctx, container, "Summary Provider");
        final List<String> sumProvIds = new ArrayList<>();
        final List<String> sumProvLabels = new ArrayList<>();
        sumProvIds.add("same");
        sumProvLabels.add("Same as Transcription Provider");
        int selSumIdx = 0;
        for (int i = 0; i < allProviders.size(); i++) {
            sumProvIds.add(allProviders.get(i).id);
            sumProvLabels.add(allProviders.get(i).label);
            if (allProviders.get(i).id.equals(settings.getSummaryProvider())) {
                selSumIdx = i + 1;
            }
        }
        final Spinner spSumProvider = addSpinner(ctx, container, sumProvLabels, selSumIdx);
        addLabel(ctx, container, "Summary Model Override (optional)", subColor);
        final EditText etSumModel = addEditText(ctx, container, "Default for summary provider", settings.getCustomSummaryModel(), false);

        addSectionHeader(ctx, container, "Advanced / Custom Gateway");
        addLabel(ctx, container, "Custom Base URL (OpenAI-compatible / proxy)", subColor);
        final EditText etBaseUrl = addEditText(ctx, container, "https://api.example.com/v1", settings.getBaseUrl(), false);
        addLabel(ctx, container, "Custom Transcription Model ID (optional)", subColor);
        final EditText etCustomModel = addEditText(ctx, container, "Leave blank to use dropdown", settings.getCustomModel(), false);
        addLabel(ctx, container, "Audio Transport Mode (auto / whisper / multimodal)", subColor);
        final List<String> modes = new ArrayList<>();
        modes.add(AiProviders.MODE_AUTO);
        modes.add(AiProviders.MODE_WHISPER);
        modes.add(AiProviders.MODE_MULTIMODAL);
        int selMode = Math.max(0, modes.indexOf(settings.getAudioMode()));
        final Spinner spAudioMode = addSpinner(ctx, container, modes, selMode);
        addLabel(ctx, container, "Extra Headers JSON (optional)", subColor);
        final EditText etHeaders = addEditText(ctx, container, "{\"X-Custom\":\"value\"}", settings.getHeadersJson(), false);
        addLabel(ctx, container, "Organization ID (optional)", subColor);
        final EditText etOrg = addEditText(ctx, container, "org-...", settings.getOrganization(), false);

        LinearLayout actionRow = new LinearLayout(ctx);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setGravity(Gravity.CENTER_VERTICAL);
        actionRow.setPadding(0, dp(ctx, 14), 0, 0);

        Button btnTest = new Button(ctx);
        btnTest.setText("Test Connection");
        Button btnClear = new Button(ctx);
        btnClear.setText("Clear Cache");
        actionRow.addView(btnTest);
        actionRow.addView(btnClear);
        container.addView(actionRow);

        Runnable saveCurrent = () -> {
            AiProviders.ProviderDef selected = allProviders.get(spProvider.getSelectedItemPosition());
            settings.setServiceEnabled(swEnabled.isChecked());
            settings.setAutoTranscribe(swAuto.isChecked());
            settings.setSummarize(swSummarize.isChecked());
            settings.setNotifyTranscript(swNotify.isChecked());
            settings.setSuppressVoiceNotif(swSuppress.isChecked());
            settings.setProvider(selected.id);
            int mIdx = spModel.getSelectedItemPosition();
            if (mIdx >= 0 && mIdx < currentModelIds.size()) {
                settings.setModel(currentModelIds.get(mIdx));
            }
            settings.setApiKey(selected.id, etApiKey.getText().toString());
            settings.setSummaryProvider(sumProvIds.get(spSumProvider.getSelectedItemPosition()));
            settings.setCustomSummaryModel(etSumModel.getText().toString());
            settings.setBaseUrl(etBaseUrl.getText().toString());
            settings.setCustomModel(etCustomModel.getText().toString());
            settings.setAudioMode(modes.get(spAudioMode.getSelectedItemPosition()));
            settings.setHeadersJson(etHeaders.getText().toString());
            settings.setOrganization(etOrg.getText().toString());
        };

        btnTest.setOnClickListener(v -> {
            saveCurrent.run();
            Toast.makeText(ctx, "Testing AI connection...", Toast.LENGTH_SHORT).show();
            Executors.newSingleThreadExecutor().execute(() -> {
                try {
                    String reply = new AiHttpClient(settings).testConnection();
                    new Handler(Looper.getMainLooper()).post(() ->
                            Toast.makeText(ctx, "Connected! Reply: " + reply, Toast.LENGTH_LONG).show());
                } catch (Throwable t) {
                    new Handler(Looper.getMainLooper()).post(() ->
                            Toast.makeText(ctx, "Connection failed: " + t.getMessage(), Toast.LENGTH_LONG).show());
                }
            });
        });

        btnClear.setOnClickListener(v -> {
            TranscriptCacheDb db = WhatsAppPlusRuntime.getCache();
            int removed = db != null ? db.clearAll() : 0;
            Toast.makeText(ctx, "Cleared " + removed + " cached transcripts", Toast.LENGTH_SHORT).show();
        });

        new AlertDialog.Builder(ctx)
                .setTitle("WhatsApp Plus AI Settings")
                .setView(scroll)
                .setPositiveButton("Save", (d, w) -> {
                    saveCurrent.run();
                    Toast.makeText(ctx, "WhatsApp Plus settings saved", Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private static ViewGroup findBestLinearContainer(View root) {
        if (root instanceof LinearLayout) {
            LinearLayout ll = (LinearLayout) root;
            if (ll.getOrientation() == LinearLayout.VERTICAL && ll.getChildCount() > 0) {
                return ll;
            }
        }
        if (root instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) root;
            for (int i = 0; i < vg.getChildCount(); i++) {
                ViewGroup found = findBestLinearContainer(vg.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    private static Switch addSwitch(Context ctx, LinearLayout parent, String label, boolean checked, int textColor) {
        Switch sw = new Switch(ctx);
        sw.setText(label);
        sw.setChecked(checked);
        sw.setTextColor(textColor);
        sw.setPadding(0, dp(ctx, 6), 0, dp(ctx, 6));
        parent.addView(sw);
        return sw;
    }

    private static void addSectionHeader(Context ctx, LinearLayout parent, String title) {
        TextView tv = new TextView(ctx);
        tv.setText(title);
        tv.setTextColor(Color.parseColor("#25D366"));
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        tv.setPadding(0, dp(ctx, 14), 0, dp(ctx, 4));
        parent.addView(tv);
    }

    private static void addLabel(Context ctx, LinearLayout parent, String text, int color) {
        TextView tv = new TextView(ctx);
        tv.setText(text);
        tv.setTextColor(color);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setPadding(0, dp(ctx, 6), 0, dp(ctx, 2));
        parent.addView(tv);
    }

    private static Spinner addSpinner(Context ctx, LinearLayout parent, List<String> items, int selection) {
        Spinner sp = new Spinner(ctx);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(ctx, android.R.layout.simple_spinner_dropdown_item, items);
        sp.setAdapter(adapter);
        if (selection >= 0 && selection < items.size()) sp.setSelection(selection);
        parent.addView(sp);
        return sp;
    }

    private static EditText addEditText(Context ctx, LinearLayout parent, String hint, String value, boolean secret) {
        EditText et = new EditText(ctx);
        et.setHint(hint);
        et.setText(value);
        et.setSingleLine(true);
        if (secret) {
            et.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        }
        parent.addView(et);
        return et;
    }

    private static boolean isDarkTheme(Context ctx) {
        int mode = ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private static int dp(Context ctx, int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, ctx.getResources().getDisplayMetrics()));
    }

    private SettingsDialog() {}
}
