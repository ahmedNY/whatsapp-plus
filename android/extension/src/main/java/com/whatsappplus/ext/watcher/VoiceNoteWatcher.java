package com.whatsappplus.ext.watcher;

import android.content.Context;
import android.os.Environment;
import android.os.FileObserver;
import android.util.Log;

import com.whatsappplus.ext.ai.AiHttpClient;
import com.whatsappplus.ext.cache.TranscriptCacheDb;
import com.whatsappplus.ext.config.SettingsStore;
import com.whatsappplus.ext.notify.TranscriptNotifier;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Watches WhatsApp's local Voice Notes storage for newly received .opus files and
 * auto-transcribes them in the background without ever sending read/played receipts.
 */
public final class VoiceNoteWatcher {
    private static final String TAG = "WhatsAppPlus";

    public interface TranscriptListener {
        void onTranscriptReady(File file, TranscriptCacheDb.CacheEntry entry);
    }

    private final Context context;
    private final SettingsStore settings;
    private final AiHttpClient aiClient;
    private final TranscriptCacheDb cache;
    private final TranscriptNotifier notifier;

    private final ExecutorService workerPool = Executors.newFixedThreadPool(2);
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private final Set<String> inFlight = Collections.newSetFromMap(new ConcurrentHashMap<String, Boolean>());
    private final Set<String> seenAtBoot = Collections.newSetFromMap(new ConcurrentHashMap<String, Boolean>());
    private final List<FileObserver> observers = new ArrayList<>();
    private final Set<TranscriptListener> listeners = Collections.newSetFromMap(new ConcurrentHashMap<TranscriptListener, Boolean>());

    private volatile boolean started = false;

    public VoiceNoteWatcher(
            Context context,
            SettingsStore settings,
            AiHttpClient aiClient,
            TranscriptCacheDb cache,
            TranscriptNotifier notifier) {
        this.context = context.getApplicationContext();
        this.settings = settings;
        this.aiClient = aiClient;
        this.cache = cache;
        this.notifier = notifier;
    }

    public void addListener(TranscriptListener listener) {
        if (listener != null) listeners.add(listener);
    }

    public void removeListener(TranscriptListener listener) {
        if (listener != null) listeners.remove(listener);
    }

    public synchronized void start() {
        if (started) return;
        started = true;
        workerPool.execute(() -> {
            snapshotExistingFiles();
            attachObservers();
        });
        scheduler.scheduleWithFixedDelay(this::scanForNewVoiceNotes, 8, 6, TimeUnit.SECONDS);
    }

    public List<File> getVoiceNoteRoots() {
        List<File> roots = new ArrayList<>();
        File extStorage = Environment.getExternalStorageDirectory();
        if (extStorage != null) {
            File scoped = new File(extStorage, "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Voice Notes");
            if (scoped.exists()) roots.add(scoped);
            File legacy = new File(extStorage, "WhatsApp/Media/WhatsApp Voice Notes");
            if (legacy.exists()) roots.add(legacy);
        }
        return roots;
    }

    public List<File> listRecentVoiceNotes(int maxCount) {
        List<File> all = new ArrayList<>();
        for (File root : getVoiceNoteRoots()) {
            collectOpusFiles(root, all);
        }
        Collections.sort(all, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return Long.compare(b.lastModified(), a.lastModified());
            }
        });
        if (all.size() > maxCount) {
            return new ArrayList<>(all.subList(0, maxCount));
        }
        return all;
    }

    private void snapshotExistingFiles() {
        for (File root : getVoiceNoteRoots()) {
            List<File> files = new ArrayList<>();
            collectOpusFiles(root, files);
            for (File f : files) {
                seenAtBoot.add(f.getAbsolutePath());
            }
        }
    }

    private void attachObservers() {
        for (File root : getVoiceNoteRoots()) {
            watchDirectory(root);
            File[] subDirs = root.listFiles();
            if (subDirs != null) {
                for (File sub : subDirs) {
                    if (sub.isDirectory()) watchDirectory(sub);
                }
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void watchDirectory(final File dir) {
        try {
            FileObserver observer = new FileObserver(dir.getAbsolutePath(),
                    FileObserver.CLOSE_WRITE | FileObserver.MOVED_TO | FileObserver.CREATE) {
                @Override
                public void onEvent(int event, String path) {
                    if (path == null) return;
                    File target = new File(dir, path);
                    if (target.isDirectory()) {
                        watchDirectory(target);
                    } else if (isVoiceNoteFile(target)) {
                        handleNewVoiceNote(target);
                    }
                }
            };
            observer.startWatching();
            observers.add(observer);
        } catch (Throwable t) {
            Log.w(TAG, "Unable to attach FileObserver on " + dir, t);
        }
    }

    private void scanForNewVoiceNotes() {
        if (!settings.isServiceEnabled() || !settings.isAutoTranscribe()) return;
        try {
            long cutoff = System.currentTimeMillis() - 120_000L;
            for (File root : getVoiceNoteRoots()) {
                List<File> files = new ArrayList<>();
                collectOpusFiles(root, files);
                for (File f : files) {
                    String path = f.getAbsolutePath();
                    if (!seenAtBoot.contains(path) && f.lastModified() >= cutoff && f.length() > 128) {
                        seenAtBoot.add(path);
                        handleNewVoiceNote(f);
                    }
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private void handleNewVoiceNote(final File file) {
        if (!settings.isServiceEnabled() || !settings.isAutoTranscribe()) return;
        if (!isVoiceNoteFile(file)) return;
        transcribeFileAsync(file, true, null);
    }

    public void transcribeFileAsync(final File file, final boolean postNotification, final TranscriptListener callback) {
        if (file == null || !file.exists()) return;
        final String key = cacheKeyFor(file);
        TranscriptCacheDb.CacheEntry cached = cache.get(key);
        if (cached != null) {
            if (callback != null) callback.onTranscriptReady(file, cached);
            return;
        }
        if (!inFlight.add(key)) return;

        workerPool.execute(() -> {
            try {
                // Brief debounce so WhatsApp finishes flushing the .opus file
                Thread.sleep(600);
                AiHttpClient.TranscriptionResult res = aiClient.transcribeAndMaybeSummarize(file);
                if (res.transcript != null && !res.transcript.isEmpty()) {
                    cache.put(key, res.transcript, res.summary, res.provider, res.model);
                    TranscriptCacheDb.CacheEntry entry = new TranscriptCacheDb.CacheEntry(
                            key, res.transcript, res.summary, res.provider, res.model, System.currentTimeMillis());
                    if (postNotification && settings.isNotifyTranscript()) {
                        notifier.postTranscript("Voice Note Transcript", res.transcript, res.summary);
                    }
                    if (callback != null) callback.onTranscriptReady(file, entry);
                    for (TranscriptListener l : listeners) {
                        try { l.onTranscriptReady(file, entry); } catch (Throwable ignored) {}
                    }
                }
            } catch (Throwable t) {
                Log.w(TAG, "Voice note transcription failed for " + file.getName() + ": " + t.getMessage());
            } finally {
                inFlight.remove(key);
            }
        });
    }

    public static String cacheKeyFor(File file) {
        return file.getName() + ":" + file.length();
    }

    private static boolean isVoiceNoteFile(File f) {
        if (f == null || !f.isFile()) return false;
        String name = f.getName().toLowerCase();
        return name.endsWith(".opus") || name.endsWith(".ogg") || name.endsWith(".m4a") || name.endsWith(".aac");
    }

    private static void collectOpusFiles(File dir, List<File> out) {
        if (dir == null || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File c : children) {
            if (c.isDirectory()) {
                collectOpusFiles(c, out);
            } else if (isVoiceNoteFile(c)) {
                out.add(c);
            }
        }
    }
}
